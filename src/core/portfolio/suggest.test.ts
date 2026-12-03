import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { labelSnapshots, settings, suggestionLines, suggestions } from '../db/schema';
import { addBars, addSnapshot, makeTestDb, stockIdOf } from '../journal/test-db';
import { getSuggestion } from '../queries/suggestion';
import { setFeeRule } from '../queries/settings';
import { createSuggestion } from './suggest';

const NOW = new Date('2026-12-03T10:00:00Z');
let db: Db;
beforeEach(() => {
  db = makeTestDb();
});

/** A buy-labelled stock with a price and a given 60-day volatility. */
function buyStock(ticker: string, price: number, vol: number, label: 'buy' | 'hold' | 'sell' = 'buy', date = '2026-12-02') {
  addBars(db, ticker, { [date]: price });
  addSnapshot(db, ticker, date, label);
  db.update(labelSnapshots)
    .set({ signals: JSON.stringify({ trend: 2, momentum: 1, rsi: 0, volatility: 0, values: { close: price, sma50: 1, sma200: 1, ret63: 0.1, rsi14: 50, vol60Ann: vol } }) })
    .where(and(eq(labelSnapshots.stockId, stockIdOf(db, ticker)), eq(labelSnapshots.tradeDate, date)))
    .run();
}

describe('createSuggestion', () => {
  it('suggests only Buy stocks, saves it, and total + cash equals the budget', () => {
    buyStock('AAPL', 100, 0.2);
    buyStock('MSFT', 50, 0.2);
    buyStock('WMT', 80, 0.2, 'hold');
    buyStock('XOM', 60, 0.2, 'sell');
    const id = createSuggestion(db, { market: 'US', budgetMinor: 100_000, risk: 'balanced' }, NOW);
    const s = getSuggestion(db, id)!;

    expect(s.lines.map((l) => l.ticker)).toEqual(['AAPL', 'MSFT']);
    const spent = s.lines.reduce((t, l) => t + l.costMinor + l.feeMinor, 0);
    expect(spent + s.cashMinor).toBe(100_000);
    expect(s).toMatchObject({ market: 'US', risk: 'balanced', budgetMinor: 100_000, tradeDate: '2026-12-02', createdAt: NOW.toISOString() });
    // Balanced: 10% cash aside, then each stock capped at 25% of the investable 90% = 22.5% of budget, so 55% is cash
    expect(s.summary).toBe('2 Buy stocks, 55% kept as cash (Balanced).');
  });

  it('with no Buy stocks, saves an all-cash suggestion with a clear message', () => {
    buyStock('AAPL', 100, 0.2, 'hold');
    const s = getSuggestion(db, createSuggestion(db, { market: 'US', budgetMinor: 50_000, risk: 'balanced' }, NOW))!;
    expect(s.lines).toEqual([]);
    expect(s.cashMinor).toBe(50_000);
    expect(s.summary).toMatch(/No Buy-labelled stocks today/);
  });

  it('changing the risk level visibly changes the mix (PRD story 5)', () => {
    buyStock('AAPL', 100, 0.2);
    buyStock('MSFT', 100, 0.3); // too jumpy for Conservative (cap 25%)
    buyStock('WMT', 100, 0.5); // too jumpy for Balanced (cap 40%)
    const tickers = (risk: 'conservative' | 'balanced' | 'aggressive') =>
      getSuggestion(db, createSuggestion(db, { market: 'US', budgetMinor: 1_000_000, risk }, NOW))!.lines.map((l) => l.ticker);
    expect(tickers('conservative')).toEqual(['AAPL']);
    expect(tickers('balanced')).toEqual(['AAPL', 'MSFT']);
    expect(tickers('aggressive')).toEqual(['AAPL', 'MSFT', 'WMT']);
  });

  it('subtracts the market\'s fee setting', () => {
    buyStock('AAPL', 100, 0.2);
    setFeeRule(db, 'US', { kind: 'flat', minor: 500 });
    const s = getSuggestion(db, createSuggestion(db, { market: 'US', budgetMinor: 100_000, risk: 'aggressive' }, NOW))!;
    expect(s.fee).toEqual({ kind: 'flat', minor: 500 });
    expect(s.lines[0].feeMinor).toBe(500);
    expect(s.lines[0].costMinor + s.lines[0].feeMinor + s.cashMinor).toBe(100_000);
  });

  it('uses a saved risk override', () => {
    buyStock('AAPL', 100, 0.2);
    db.insert(settings).values({ key: 'risk:balanced', value: JSON.stringify({ cashBp: 5000 }) }).run();
    const s = getSuggestion(db, createSuggestion(db, { market: 'US', budgetMinor: 100_000, risk: 'balanced' }, NOW))!;
    expect(s.cashMinor).toBeGreaterThanOrEqual(50_000); // 50% cash instead of the default 10%
  });

  it('warns when the picks are concentrated in one sector (PRD story 9)', () => {
    buyStock('AAPL', 100, 0.2); // both Information Technology
    buyStock('MSFT', 100, 0.2);
    const s = getSuggestion(db, createSuggestion(db, { market: 'US', budgetMinor: 100_000, risk: 'aggressive' }, NOW))!;
    expect(s.sectorWarnings.map((w) => w.sector)).toEqual(['Information Technology']);
  });

  it('only uses stocks of the chosen market, and skips stocks with no price', () => {
    buyStock('AAPL', 100, 0.2);
    buyStock('1155.KL', 10, 0.2);
    addSnapshot(db, 'MSFT', '2026-12-02', 'buy'); // label but no bars
    expect(getSuggestion(db, createSuggestion(db, { market: 'MY', budgetMinor: 100_000, risk: 'aggressive' }, NOW))!.lines.map((l) => l.ticker)).toEqual(['1155.KL']);
    expect(getSuggestion(db, createSuggestion(db, { market: 'US', budgetMinor: 100_000, risk: 'aggressive' }, NOW))!.lines.map((l) => l.ticker)).toEqual(['AAPL']);
  });

  it('treats unknown volatility as too jumpy for capped levels, but fine for Aggressive', () => {
    addBars(db, 'AAPL', { '2026-12-02': 100 });
    addSnapshot(db, 'AAPL', '2026-12-02', 'buy'); // signals "{}" has no vol
    const lines = (risk: 'balanced' | 'aggressive') =>
      getSuggestion(db, createSuggestion(db, { market: 'US', budgetMinor: 100_000, risk }, NOW))!.lines.length;
    expect(lines('balanced')).toBe(0);
    expect(lines('aggressive')).toBe(1);
  });

  it('rejects bad input and a market with no labels yet', () => {
    expect(() => createSuggestion(db, { market: 'US', budgetMinor: 1000, risk: 'balanced' }, NOW)).toThrowError(expect.objectContaining({ code: 'NO_DATA' }));
    buyStock('AAPL', 100, 0.2);
    for (const budgetMinor of [0, -5, 1.5, Number.NaN, 2_000_000_000]) {
      expect(() => createSuggestion(db, { market: 'US', budgetMinor, risk: 'balanced' }, NOW)).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    }
    expect(() => createSuggestion(db, { market: 'US', budgetMinor: 1000, risk: 'reckless' as never }, NOW)).toThrow(/Risk level/);
    expect(() => createSuggestion(db, { market: 'XX' as never, budgetMinor: 1000, risk: 'balanced' }, NOW)).toThrow(/Market/);
  });

  it('writes nothing when it throws', () => {
    expect(() => createSuggestion(db, { market: 'US', budgetMinor: 0, risk: 'balanced' }, NOW)).toThrow();
    expect(db.select().from(suggestions).all()).toEqual([]);
    expect(db.select().from(suggestionLines).all()).toEqual([]);
  });
});
