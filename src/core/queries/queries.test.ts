import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/client';
import { labelSnapshots, reasonCache, stocks, suggestionLines, suggestions } from '../db/schema';
import { addBars, addRec, addSnapshot, makeTestDb, stockIdOf } from '../journal/test-db';
import { recordTrade } from '../journal/trades-repo';
import type { SignalBreakdown } from '../types';
import { getChart } from './chart';
import { getDashboard, getLabelChangesSinceLastVisit, getStockRows, SPARKLINE_BARS } from './dashboard';
import { getJournal } from './journal';
import { getLatestSuggestion } from './suggestion';
import { templateReason } from './template-fallback';
import { getLastVisit, markVisited } from './visit';

// The real getMetrics belongs to Track A (1A.8). Mock it so these tests only check OUR read model.
vi.mock('../metrics/index', () => ({
  getMetrics: () => ({
    followThrough: 0.5,
    missedGain: 0.04,
    guardrail: { followedRet: 0.03, indexRet: 0.01, pass: true },
    whatIf: { 1: { ifFollowed: 0.12, whatYouDid: 0 } },
    tradeOutcome: { 1: 0.07 },
  }),
}));

const MICRO = 1_000_000;
const NOW = new Date('2026-12-03T10:00:00Z');

let db: Db;
beforeEach(() => {
  db = makeTestDb();
});

const signals = (over: Partial<SignalBreakdown> = {}): SignalBreakdown => ({
  trend: 2,
  momentum: 1,
  rsi: 0,
  volatility: 0,
  values: { close: 100, sma50: 95, sma200: 90, ret63: 0.083, rsi14: 55, vol60Ann: 0.2 },
  ...over,
});

/** A real-looking snapshot (with signals JSON), unlike addSnapshot which stores "{}". */
function addRichSnapshot(ticker: string, tradeDate: string, label: 'buy' | 'hold' | 'sell', sig = signals()) {
  addSnapshot(db, ticker, tradeDate, label);
  db.update(labelSnapshots)
    .set({ signals: JSON.stringify(sig) })
    .where(and(eq(labelSnapshots.stockId, stockIdOf(db, ticker)), eq(labelSnapshots.tradeDate, tradeDate)))
    .run();
}

describe('templateReason (local fallback)', () => {
  const base = { ticker: 'AAPL', name: 'Apple', score: 3 };

  it('uses the two strongest signals and the verdict', () => {
    const text = templateReason({ ...base, label: 'buy', signals: signals() });
    expect(text).toBe('Price is above its 50- and 200-day averages and it is up 8% over 3 months. Looks like a buy.');
  });

  it('describes a downtrend', () => {
    const text = templateReason({
      ...base,
      label: 'sell',
      signals: signals({ trend: -2, momentum: -1, values: { ...signals().values, ret63: -0.15 } }),
    });
    expect(text).toBe('Price is below its 50- and 200-day averages and it is down 15% over 3 months. Better to avoid or exit.');
  });

  it('is never empty, even with no signal at all', () => {
    const text = templateReason({ ...base, label: 'hold', signals: signals({ trend: 0, momentum: 0 }) });
    expect(text).toBe('No strong signal either way. Best to hold.');
  });

  it('is deterministic', () => {
    const input = { ...base, label: 'buy' as const, signals: signals() };
    expect(templateReason(input)).toBe(templateReason(input));
  });
});

describe('getStockRows / getDashboard', () => {
  it('lists only listed, non-index stocks of the market', () => {
    db.update(stocks).set({ onList: false }).where(eq(stocks.ticker, 'MSFT')).run();
    const us = getStockRows(db, 'US').map((r) => r.ticker);
    expect(us).toHaveLength(24); // 25 seeded US stocks minus MSFT
    expect(us).not.toContain('MSFT');
    expect(us).not.toContain('^GSPC');
    expect(us).not.toContain('1155.KL');
    expect(getStockRows(db, 'MY')).toHaveLength(30);
  });

  it('price is the latest raw close, change is vs the day before, sparkline is oldest-first and capped at 63', () => {
    const closes: Record<string, number> = {};
    for (let i = 0; i < 70; i++) closes[`2026-10-${String(i + 1).padStart(2, '0')}`] = 100 + i; // not real dates, only ordering matters
    closes['2026-11-01'] = 200;
    closes['2026-11-02'] = 220;
    addBars(db, 'AAPL', closes);
    const row = getStockRows(db, 'US').find((r) => r.ticker === 'AAPL')!;
    expect(row.price).toBe(220);
    expect(row.changePct).toBeCloseTo(0.1, 9);
    expect(row.sparkline).toHaveLength(SPARKLINE_BARS);
    expect(row.sparkline.at(-1)).toBe(220);
    expect(row.sparkline[0]).toBeLessThan(row.sparkline.at(-1)!);
  });

  it('a stock with no bars has null price and change, and an empty sparkline', () => {
    const row = getStockRows(db, 'US')[0];
    expect(row).toMatchObject({ price: null, changePct: null, sparkline: [] });
  });

  it('every stock gets a non-empty reason; no snapshot means label null and "not enough history"', () => {
    addRichSnapshot('AAPL', '2026-12-02', 'buy');
    const rows = getStockRows(db, 'US');
    for (const r of rows) expect(r.reason.text.length).toBeGreaterThan(0);
    const noSnap = rows.find((r) => r.ticker === 'MSFT')!;
    expect(noSnap).toMatchObject({ label: null, labelDate: null, score: null });
    expect(noSnap.reason.text).toMatch(/not enough history/i);
  });

  it('uses the cached reason when it belongs to the same trade date as the label', () => {
    addRichSnapshot('AAPL', '2026-12-02', 'buy');
    db.insert(reasonCache).values({ stockId: stockIdOf(db, 'AAPL'), tradeDate: '2026-12-02', text: 'Cached words.', source: 'ai' }).run();
    const row = getStockRows(db, 'US').find((r) => r.ticker === 'AAPL')!;
    expect(row.reason).toEqual({ text: 'Cached words.', source: 'ai' });
    expect(row).toMatchObject({ label: 'buy', labelDate: '2026-12-02' });
  });

  it('falls back to the template when the cached reason is for an older date, or missing', () => {
    addRichSnapshot('AAPL', '2026-12-02', 'buy');
    const id = stockIdOf(db, 'AAPL');
    db.insert(reasonCache).values({ stockId: id, tradeDate: '2026-12-01', text: 'Stale words.', source: 'ai' }).run();
    let row = getStockRows(db, 'US').find((r) => r.ticker === 'AAPL')!;
    expect(row.reason.source).toBe('template');
    expect(row.reason.text).toContain('Looks like a buy');

    db.delete(reasonCache).run();
    row = getStockRows(db, 'US').find((r) => r.ticker === 'AAPL')!;
    expect(row.reason.source).toBe('template');
  });

  it('survives snapshot signals that are not full JSON (e.g. "{}")', () => {
    addSnapshot(db, 'AAPL', '2026-12-02', 'sell'); // signals = "{}"
    const row = getStockRows(db, 'US').find((r) => r.ticker === 'AAPL')!;
    expect(row.reason.text.length).toBeGreaterThan(0);
  });

  it('marks held stocks and includes the holdings summary', () => {
    recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-12-01', source: 'app' }, NOW);
    addBars(db, 'AAPL', { '2026-12-02': 110 });
    const d = getDashboard(db, 'US');
    expect(d.stocks.find((r) => r.ticker === 'AAPL')!.held).toBe(true);
    expect(d.stocks.find((r) => r.ticker === 'MSFT')!.held).toBe(false);
    expect(d.holdings.holdings).toHaveLength(1);
  });

  it('reports data-as-of dates for prices (index) and labels', () => {
    addBars(db, '^GSPC', { '2026-12-01': 4000, '2026-12-02': 4100 });
    addRichSnapshot('AAPL', '2026-12-02', 'buy');
    expect(getDashboard(db, 'US').dataAsOf).toEqual({ prices: '2026-12-02', labels: '2026-12-02' });
    expect(getDashboard(db, 'MY').dataAsOf).toEqual({ prices: null, labels: null });
  });
});

describe('since-last-visit banner (PRD story 8)', () => {
  function setup() {
    recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-11-20', source: 'app' }, NOW);
    addSnapshot(db, 'MSFT', '2026-12-01', 'hold');
    addSnapshot(db, 'MSFT', '2026-12-02', 'buy'); // flip, not held
    addSnapshot(db, 'AAPL', '2026-12-01', 'hold');
    addSnapshot(db, 'AAPL', '2026-12-02', 'sell'); // flip, held
    addSnapshot(db, 'WMT', '2026-12-01', 'hold');
    addSnapshot(db, 'WMT', '2026-12-02', 'hold'); // no flip
  }

  it('shows no banner on a first visit', () => {
    setup();
    const d = getDashboard(db, 'US');
    expect(d.firstVisit).toBe(true);
    expect(d.labelChangesSinceLastVisit).toEqual([]);
  });

  it('lists flips since the last visit, held stocks first', () => {
    setup();
    markVisited(db, 'US', new Date('2026-12-01T12:00:00Z'));
    const changes = getDashboard(db, 'US').labelChangesSinceLastVisit;
    expect(changes.map((c) => [c.ticker, c.from, c.to, c.held])).toEqual([
      ['AAPL', 'hold', 'sell', true],
      ['MSFT', 'hold', 'buy', false],
    ]);
    expect(changes[0]).toMatchObject({ fromDate: '2026-12-01', toDate: '2026-12-02' });
  });

  it('is gone on the next open, once the visit has been marked', () => {
    setup();
    markVisited(db, 'US', new Date('2026-12-01T12:00:00Z'));
    expect(getLabelChangesSinceLastVisit(db, 'US')).toHaveLength(2);
    markVisited(db, 'US', new Date('2026-12-03T10:00:00Z'));
    expect(getLabelChangesSinceLastVisit(db, 'US')).toEqual([]);
  });

  it('skips stocks that have no snapshot on or before the last visit', () => {
    addSnapshot(db, 'MSFT', '2026-12-02', 'buy');
    markVisited(db, 'US', new Date('2026-12-01T12:00:00Z'));
    expect(getLabelChangesSinceLastVisit(db, 'US')).toEqual([]);
  });

  it('keeps the two markets apart', () => {
    setup();
    markVisited(db, 'US', new Date('2026-12-01T12:00:00Z'));
    expect(getLabelChangesSinceLastVisit(db, 'MY')).toEqual([]);
    expect(getLastVisit(db, 'MY')).toBeNull();
  });
});

describe('markVisited / getLastVisit', () => {
  it('stores and updates an ISO timestamp', () => {
    expect(getLastVisit(db, 'US')).toBeNull();
    markVisited(db, 'US', new Date('2026-12-01T12:00:00Z'));
    expect(getLastVisit(db, 'US')).toBe('2026-12-01T12:00:00.000Z');
    markVisited(db, 'US', new Date('2026-12-03T10:00:00Z'));
    expect(getLastVisit(db, 'US')).toBe('2026-12-03T10:00:00.000Z');
  });
});

describe('getChart', () => {
  function bars(n: number) {
    const closes: Record<string, number> = {};
    for (let i = 0; i < n; i++) closes[`2025-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`] = i + 1;
    addBars(db, 'AAPL', closes);
  }

  it('returns the last 21 / 63 / 252 bars, oldest first', () => {
    bars(300);
    expect(getChart(db, 'AAPL', '1M').points).toHaveLength(21);
    expect(getChart(db, 'AAPL', '3M').points).toHaveLength(63);
    const y = getChart(db, 'AAPL', '1Y');
    expect(y.points).toHaveLength(252);
    expect(y.points.at(-1)!.close).toBe(300);
    expect(y.points[0].date < y.points.at(-1)!.date).toBe(true);
  });

  it('returns what it has when history is shorter than the range', () => {
    bars(10);
    expect(getChart(db, 'AAPL', '1Y').points).toHaveLength(10);
  });

  it('rejects an unknown ticker and a bad range', () => {
    expect(() => getChart(db, 'NOPE', '1M')).toThrowError(expect.objectContaining({ code: 'UNKNOWN_TICKER' }));
    expect(() => getChart(db, 'AAPL', '5Y' as never)).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
  });
});

describe('getLatestSuggestion', () => {
  function save(market: 'US' | 'MY', lines: { ticker: string; cost: number }[]) {
    const s = db
      .insert(suggestions)
      .values({ createdAt: NOW.toISOString(), tradeDate: '2026-12-02', market, budgetMinor: 100_000, risk: 'balanced', feeRule: '{"kind":"flat","minor":100}', cashMinor: 1000, summary: 'summary' })
      .returning({ id: suggestions.id })
      .get();
    for (const l of lines) {
      db.insert(suggestionLines)
        .values({ suggestionId: s.id, stockId: stockIdOf(db, l.ticker), weightBp: 2500, qtyMicro: MICRO, price: 10, costMinor: l.cost, feeMinor: 100 })
        .run();
    }
    return s.id;
  }

  it('is null when there is no suggestion', () => {
    expect(getLatestSuggestion(db, 'US')).toBeNull();
  });

  it('returns the newest suggestion of that market, with joined lines and the parsed fee', () => {
    save('US', [{ ticker: 'WMT', cost: 5000 }]);
    const newest = save('US', [{ ticker: 'AAPL', cost: 6000 }, { ticker: 'XOM', cost: 4000 }]);
    save('MY', [{ ticker: '1155.KL', cost: 1000 }]);
    const s = getLatestSuggestion(db, 'US')!;
    expect(s.id).toBe(newest);
    expect(s.fee).toEqual({ kind: 'flat', minor: 100 });
    expect(s.lines.map((l) => [l.ticker, l.name, l.sector, l.tracked])).toEqual([
      ['AAPL', 'Apple', 'Information Technology', false],
      ['XOM', 'ExxonMobil', 'Energy', false],
    ]);
    expect(s.sectorWarnings).toEqual([{ sector: 'Information Technology', shareBp: 6000 }]);
    expect(s.lines[0].recommendationId).toBeNull();
  });

  it('shows the recommendation status once a line is tracked', () => {
    save('US', [{ ticker: 'AAPL', cost: 6000 }]);
    const lineId = db.select().from(suggestionLines).get()!.id;
    const recId = addRec(db, 'AAPL', { suggestionLineId: lineId, source: 'suggestion', status: 'followed' });
    db.update(suggestionLines).set({ tracked: true }).where(eq(suggestionLines.id, lineId)).run();
    const line = getLatestSuggestion(db, 'US')!.lines[0];
    expect(line).toMatchObject({ tracked: true, recommendationId: recId, recommendationStatus: 'followed' });
  });
});

describe('getJournal', () => {
  function setup() {
    recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-11-20', source: 'mcp' }, NOW);
    recordTrade(db, { ticker: 'AAPL', side: 'sell', qtyMicro: MICRO, price: 120, date: '2026-12-02', source: 'app' }, NOW);
    recordTrade(db, { ticker: '1155.KL', side: 'buy', qtyMicro: MICRO, price: 10, date: '2026-12-01', source: 'app' }, NOW);
    addRec(db, 'AAPL', { recDate: '2026-11-25', status: 'ignored' }); // id 1 (metrics mock has what-if for id 1)
    addRec(db, 'AAPL', { recDate: '2026-12-01', status: 'pending' });
    addRec(db, '1155.KL', { recDate: '2026-12-01' });
  }

  it('returns recommendations and trades of the market, newest first, with names', () => {
    setup();
    const j = getJournal(db, 'US');
    expect(j.recommendations.map((r) => [r.id, r.ticker, r.status])).toEqual([
      [2, 'AAPL', 'pending'],
      [1, 'AAPL', 'ignored'],
    ]);
    expect(j.trades.map((t) => [t.date, t.side, t.source, t.name])).toEqual([
      ['2026-12-02', 'sell', 'app', 'Apple'],
      ['2026-11-20', 'buy', 'mcp', 'Apple'],
    ]);
    expect(getJournal(db, 'MY').trades).toHaveLength(1);
  });

  it('attaches what-if and trade outcome from the metrics (null when unknown)', () => {
    setup();
    const j = getJournal(db, 'US');
    expect(j.recommendations.find((r) => r.id === 1)!.whatIf).toEqual({ ifFollowed: 0.12, whatYouDid: 0 });
    expect(j.recommendations.find((r) => r.id === 2)!.whatIf).toEqual({ ifFollowed: null, whatYouDid: null });
    expect(j.trades.find((t) => t.id === 1)!.outcome).toBe(0.07);
    expect(j.trades.find((t) => t.id === 2)!.outcome).toBeNull();
  });

  it('includes the headline metrics', () => {
    expect(getJournal(db, 'US').metrics).toEqual({
      followThrough: 0.5,
      missedGain: 0.04,
      guardrail: { followedRet: 0.03, indexRet: 0.01, pass: true },
    });
  });

  it('`since` filters by recommendation date and trade date', () => {
    setup();
    const j = getJournal(db, 'US', '2026-12-01');
    expect(j.recommendations.map((r) => r.id)).toEqual([2]);
    expect(j.trades.map((t) => t.date)).toEqual(['2026-12-02']);
  });

  it('is empty, not an error, with no data', () => {
    expect(getJournal(db, 'US')).toMatchObject({ recommendations: [], trades: [] });
  });
});
