import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { recommendations, suggestionLines, suggestions, trades } from '../db/schema';
import { StockAiError } from '../errors';
import { getHoldings } from './holdings';
import { addRec, makeTestDb, stockIdOf } from './test-db';
import { logTrade, recordTrade, trackSuggestionLine, type LogTradeInput, type TradeInput } from './trades-repo';

// 2026-12-03 10:00 UTC = 05:00 in New York, 18:00 in Kuala Lumpur: "today" is 2026-12-03 in both.
const NOW = new Date('2026-12-03T10:00:00Z');
const MICRO = 1_000_000;

let db: Db;
beforeEach(() => {
  db = makeTestDb();
});

const trade = (over: Partial<TradeInput> = {}): TradeInput => ({
  ticker: 'AAPL',
  side: 'buy',
  qtyMicro: 2 * MICRO,
  price: 100,
  date: '2026-12-01',
  source: 'app',
  ...over,
});

const recRow = (id: number) => db.select().from(recommendations).where(eq(recommendations.id, id)).get()!;

describe('recordTrade validation', () => {
  it('stores a valid trade, including the source and a fractional quantity', () => {
    const res = recordTrade(db, trade({ qtyMicro: 37_500_000, ticker: '1155.KL', price: 10.28, source: 'mcp', feeMinor: 12 }), NOW);
    const row = db.select().from(trades).where(eq(trades.id, res.tradeId)).get()!;
    expect(row).toMatchObject({ qtyMicro: 37_500_000, price: 10.28, feeMinor: 12, source: 'mcp', side: 'buy', date: '2026-12-01' });
    expect(res.recommendationId).toBeNull();
    expect(res.status).toBeNull();
  });

  it('rejects an unknown ticker', () => {
    expect(() => recordTrade(db, trade({ ticker: 'NOPE' }), NOW)).toThrowError(expect.objectContaining({ code: 'UNKNOWN_TICKER' }));
  });

  it('rejects an index', () => {
    expect(() => recordTrade(db, trade({ ticker: '^GSPC' }), NOW)).toThrow(/index/);
  });

  it('rejects quantity or price that is not above zero', () => {
    expect(() => recordTrade(db, trade({ qtyMicro: 0 }), NOW)).toThrow(StockAiError);
    expect(() => recordTrade(db, trade({ qtyMicro: -5 }), NOW)).toThrow(StockAiError);
    expect(() => recordTrade(db, trade({ qtyMicro: 1.5 }), NOW)).toThrow(StockAiError);
    expect(() => recordTrade(db, trade({ price: 0 }), NOW)).toThrow(StockAiError);
    expect(() => recordTrade(db, trade({ price: Number.NaN }), NOW)).toThrow(StockAiError);
  });

  it('rejects a negative fee and a malformed or impossible date', () => {
    expect(() => recordTrade(db, trade({ feeMinor: -1 }), NOW)).toThrow(StockAiError);
    expect(() => recordTrade(db, trade({ date: '03/12/2026' }), NOW)).toThrow(/YYYY-MM-DD/);
    expect(() => recordTrade(db, trade({ date: '2026-02-30' }), NOW)).toThrow(/real calendar date/);
  });

  it('rejects a date in the future, using the stock\'s market-local today', () => {
    expect(() => recordTrade(db, trade({ date: '2026-12-04' }), NOW)).toThrow(/future/);
    // Today itself is fine
    expect(() => recordTrade(db, trade({ date: '2026-12-03' }), NOW)).not.toThrow();
    // 2026-12-03 20:00 UTC is already 2026-12-04 in Kuala Lumpur but still 12-03 in New York
    const late = new Date('2026-12-03T20:00:00Z');
    expect(() => recordTrade(db, trade({ ticker: '1155.KL', date: '2026-12-04' }), late)).not.toThrow();
    expect(() => recordTrade(db, trade({ ticker: 'MSFT', date: '2026-12-04' }), late)).toThrow(/future/);
  });

  it('rejects a sell larger than the holding, and any sell with nothing held', () => {
    expect(() => recordTrade(db, trade({ side: 'sell' }), NOW)).toThrow(/only hold/);
    recordTrade(db, trade({ qtyMicro: 2 * MICRO }), NOW);
    expect(() => recordTrade(db, trade({ side: 'sell', qtyMicro: 2 * MICRO + 1 }), NOW)).toThrow(/only hold/);
    expect(() => recordTrade(db, trade({ side: 'sell', qtyMicro: 2 * MICRO }), NOW)).not.toThrow();
  });

  it('a sell of everything removes the holding', () => {
    recordTrade(db, trade({ qtyMicro: 2 * MICRO }), NOW);
    recordTrade(db, trade({ side: 'sell', qtyMicro: 2 * MICRO, date: '2026-12-02' }), NOW);
    expect(getHoldings(db, 'US').holdings).toEqual([]);
  });

  it('writes nothing when validation fails', () => {
    expect(() => recordTrade(db, trade({ side: 'sell' }), NOW)).toThrow();
    expect(db.select().from(trades).all()).toHaveLength(0);
  });

  it('has NO de-duplication in v1: the same trade twice gives two trades', () => {
    recordTrade(db, trade(), NOW);
    recordTrade(db, trade(), NOW);
    expect(db.select().from(trades).all()).toHaveLength(2);
  });
});

describe('recordTrade links to recommendations', () => {
  it('links a same-side trade to the pending recommendation and marks it followed', () => {
    const recId = addRec(db, 'AAPL', { action: 'buy', recDate: '2026-12-01' });
    const res = recordTrade(db, trade({ date: '2026-12-02' }), NOW);
    expect(res).toMatchObject({ recommendationId: recId, status: 'followed' });
    expect(recRow(recId)).toMatchObject({ status: 'followed', tradeId: res.tradeId });
    expect(db.select().from(trades).where(eq(trades.id, res.tradeId)).get()!.recommendationId).toBe(recId);
  });

  it('a trade on the recommendation\'s own date, with the deadline still unknown (null), is linked', () => {
    const recId = addRec(db, 'AAPL', { recDate: '2026-12-01', deadlineDate: null });
    expect(recordTrade(db, trade({ date: '2026-12-01' }), NOW).recommendationId).toBe(recId);
  });

  it('an opposite-side trade marks it "against"', () => {
    recordTrade(db, trade({ date: '2026-11-20' }), NOW); // something to sell
    const recId = addRec(db, 'AAPL', { action: 'buy' });
    const res = recordTrade(db, trade({ side: 'sell', date: '2026-12-02' }), NOW);
    expect(res).toMatchObject({ recommendationId: recId, status: 'against' });
    expect(recRow(recId).status).toBe('against');
  });

  it('never links a trade dated before the recommendation', () => {
    const recId = addRec(db, 'AAPL', { recDate: '2026-12-02' });
    const res = recordTrade(db, trade({ date: '2026-12-01' }), NOW);
    expect(res.recommendationId).toBeNull();
    expect(recRow(recId).status).toBe('pending');
  });

  it('does not link a trade after the deadline', () => {
    const recId = addRec(db, 'AAPL', { recDate: '2026-12-01', deadlineDate: '2026-12-02' });
    expect(recordTrade(db, trade({ date: '2026-12-03' }), NOW).recommendationId).toBeNull();
    expect(recRow(recId).status).toBe('pending');
    // ...but a trade ON the deadline day still counts
    expect(recordTrade(db, trade({ date: '2026-12-02' }), NOW).recommendationId).toBe(recId);
  });

  it('links to the OLDEST pending recommendation first', () => {
    const older = addRec(db, 'AAPL', { recDate: '2026-11-30' });
    const newer = addRec(db, 'AAPL', { recDate: '2026-12-01' });
    expect(recordTrade(db, trade({ date: '2026-12-02' }), NOW).recommendationId).toBe(older);
    expect(recRow(newer).status).toBe('pending');
  });

  it('ignores recommendations for other stocks and ones that are already settled', () => {
    addRec(db, 'MSFT');
    addRec(db, 'AAPL', { status: 'ignored' });
    expect(recordTrade(db, trade({ date: '2026-12-02' }), NOW).recommendationId).toBeNull();
  });

  it('an explicit recommendationId links even when it is not the oldest', () => {
    addRec(db, 'AAPL', { recDate: '2026-11-30' });
    const wanted = addRec(db, 'AAPL', { recDate: '2026-12-01' });
    expect(recordTrade(db, trade({ date: '2026-12-02', recommendationId: wanted }), NOW).recommendationId).toBe(wanted);
  });

  it('rejects an explicit recommendation that does not exist, is for another stock, or is dated after the trade', () => {
    expect(() => recordTrade(db, trade({ recommendationId: 999 }), NOW)).toThrow(/does not exist/);
    const other = addRec(db, 'MSFT');
    expect(() => recordTrade(db, trade({ recommendationId: other }), NOW)).toThrow(/different stock/);
    const later = addRec(db, 'AAPL', { recDate: '2026-12-02' });
    expect(() => recordTrade(db, trade({ date: '2026-12-01', recommendationId: later }), NOW)).toThrow(/before the recommendation/);
  });

  it('linking to an already-ignored recommendation keeps its status', () => {
    const recId = addRec(db, 'AAPL', { status: 'ignored', deadlineDate: '2026-12-02' });
    const res = recordTrade(db, trade({ date: '2026-12-03', recommendationId: recId }), NOW);
    expect(res.status).toBe('ignored');
    expect(recRow(recId).status).toBe('ignored');
  });
});

describe('trackSuggestionLine', () => {
  function makeLine(): number {
    const s = db
      .insert(suggestions)
      .values({ createdAt: NOW.toISOString(), tradeDate: '2026-12-02', market: 'US', budgetMinor: 100_000, risk: 'balanced', feeRule: '{"kind":"pct","bp":0}', cashMinor: 50_000, summary: 'x' })
      .returning({ id: suggestions.id })
      .get();
    return db
      .insert(suggestionLines)
      .values({ suggestionId: s.id, stockId: stockIdOf(db, 'AAPL'), weightBp: 2500, qtyMicro: MICRO, price: 187.5, costMinor: 18_750, feeMinor: 0 })
      .returning({ id: suggestionLines.id })
      .get().id;
  }

  it('creates a pending buy recommendation at the suggestion price and date, and marks the line tracked', () => {
    const lineId = makeLine();
    const { recommendationId } = trackSuggestionLine(db, lineId);
    expect(recRow(recommendationId)).toMatchObject({
      source: 'suggestion',
      suggestionLineId: lineId,
      action: 'buy',
      priceAtRec: 187.5,
      recDate: '2026-12-02',
      status: 'pending',
      deadlineDate: null,
    });
    expect(db.select().from(suggestionLines).where(eq(suggestionLines.id, lineId)).get()!.tracked).toBe(true);
  });

  it('is safe to call twice (same recommendation, no duplicate)', () => {
    const lineId = makeLine();
    const a = trackSuggestionLine(db, lineId);
    const b = trackSuggestionLine(db, lineId);
    expect(b).toEqual(a);
    expect(db.select().from(recommendations).all()).toHaveLength(1);
  });

  it('throws for an unknown line', () => {
    expect(() => trackSuggestionLine(db, 12345)).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});

describe('logTrade (the shared front door for the form and MCP log_trade)', () => {
  const log = (over: Partial<LogTradeInput> = {}, now = NOW) =>
    logTrade(db, { ticker: 'AAPL', side: 'buy', quantity: 2, price: 100, date: '2026-12-01', source: 'app', ...over }, now);
  const row = (id: number) => db.select().from(trades).where(eq(trades.id, id)).get()!;

  it('converts shares to micro-shares exactly, including awkward floats', () => {
    for (const [q, micro] of [[37.5, 37_500_000], [0.1, 100_000], [1.1, 1_100_000], [0.3, 300_000], [0.000001, 1], [123.456789, 123_456_789]] as const) {
      expect(row(log({ quantity: q }).tradeId).qtyMicro).toBe(micro);
    }
  });

  it('rejects more than 6 decimals, zero, negative and non-numbers', () => {
    expect(() => log({ quantity: 1.0000001 })).toThrow(/6 decimal/);
    expect(() => log({ quantity: 0 })).toThrow(/more than 0/);
    expect(() => log({ quantity: -1 })).toThrow(/more than 0/);
    expect(() => log({ quantity: Number.NaN })).toThrow(/more than 0/);
  });

  it('converts the fee from major to minor units, default 0, and rejects negatives', () => {
    expect(row(log({ fee: 1.5 }).tradeId).feeMinor).toBe(150);
    expect(row(log({ fee: 0.29 }).tradeId).feeMinor).toBe(29);
    expect(row(log().tradeId).feeMinor).toBe(0);
    expect(() => log({ fee: -1 })).toThrow(/Fee/);
  });

  it('defaults the date to today in the stock\'s own market', () => {
    // 2026-12-03 20:00 UTC: already 2026-12-04 in Kuala Lumpur, still 2026-12-03 in New York
    const late = new Date('2026-12-03T20:00:00Z');
    expect(row(log({ ticker: '1155.KL', date: undefined }, late).tradeId).date).toBe('2026-12-04');
    expect(row(log({ ticker: 'MSFT', date: undefined }, late).tradeId).date).toBe('2026-12-03');
  });

  it('unknown ticker without a date still gives a clear error', () => {
    expect(() => log({ ticker: 'NOPE', date: undefined })).toThrowError(expect.objectContaining({ code: 'UNKNOWN_TICKER' }));
  });

  it('creates the same row as recordTrade does, apart from the source (PRD story 10)', () => {
    const viaLog = row(log({ ticker: '1155.KL', quantity: 37.5, price: 10.28, fee: 1.2, source: 'mcp' }).tradeId);
    const viaRecord = row(recordTrade(db, { ticker: '1155.KL', side: 'buy', qtyMicro: 37_500_000, price: 10.28, date: '2026-12-01', feeMinor: 120, source: 'app' }, NOW).tradeId);
    const strip = ({ id, createdAt, source, ...rest }: typeof viaLog) => rest; // eslint-disable-line @typescript-eslint/no-unused-vars
    expect(strip(viaLog)).toEqual(strip(viaRecord));
    expect(viaLog.source).toBe('mcp');
  });

  it('links to a recommendation like recordTrade does', () => {
    const recId = addRec(db, 'AAPL');
    expect(log({ date: '2026-12-02' })).toMatchObject({ recommendationId: recId, status: 'followed' });
  });
});
