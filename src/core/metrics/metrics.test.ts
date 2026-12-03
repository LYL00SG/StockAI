import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { seed } from '../../../scripts/seed';
import { getDb } from '../db/client';
import { dailyBars, recommendations, stocks, trades } from '../db/schema';
import { computeMetrics, type MetricsInput, type RecInput, type TradeInput } from './compute';
import { getMetrics } from './index';

// Synthetic consecutive "trading days" (calendar weekends don't matter to the maths).
const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const days = (n: number) => Array.from({ length: n }, (_, i) => day(i));

const rec = (o: Partial<RecInput> & { id: number }): RecInput => ({
  stockId: 1, action: 'buy', priceAtRec: 100, recDate: day(0), status: 'ignored', tradeId: null, ...o,
});
const trade = (o: Partial<TradeInput> & { id: number }): TradeInput => ({ stockId: 1, side: 'buy', date: day(0), price: 100, ...o });

/** Stock 1 closes at `end` on day 20; index goes 1000 -> `indexEnd`. */
function input(over: Partial<MetricsInput> & { end?: number; indexEnd?: number; nDays?: number }): MetricsInput {
  const { end = 110, indexEnd = 1050, nDays = 30, ...rest } = over;
  return {
    recs: [], trades: [], days: days(nDays),
    closeOf: (_s, d) => (d === day(20) ? end : null),
    indexCloseOnOrBefore: (d) => (d >= day(20) ? indexEnd : 1000),
    ...rest,
  };
}

describe('whatIf', () => {
  it('buy: if followed = the 20-day move; ignored = held cash', () => {
    const m = computeMetrics(input({ recs: [rec({ id: 1, status: 'ignored' })] }));
    expect(m.whatIf[1].ifFollowed).toBeCloseTo(0.1, 10);
    expect(m.whatIf[1].whatYouDid).toBe(0);
  });
  it('sell: if followed = loss avoided (negated move)', () => {
    const m = computeMetrics(input({ end: 90, recs: [rec({ id: 1, action: 'sell' })] }));
    expect(m.whatIf[1].ifFollowed).toBeCloseTo(0.1, 10);
  });
  it('followed does what was advised; against does the opposite; pending is undecided', () => {
    const m = computeMetrics(input({ recs: [rec({ id: 1, status: 'followed' }), rec({ id: 2, status: 'against' }), rec({ id: 3, status: 'pending' })] }));
    expect(m.whatIf[1].whatYouDid).toBeCloseTo(0.1, 10);
    expect(m.whatIf[2].whatYouDid).toBeCloseTo(-0.1, 10);
    expect(m.whatIf[3].whatYouDid).toBeNull();
    expect(m.whatIf[3].ifFollowed).toBeCloseTo(0.1, 10);
  });
  it('is null until 20 trading days have passed', () => {
    const m = computeMetrics(input({ nDays: 15, recs: [rec({ id: 1 })] }));
    expect(m.whatIf[1]).toEqual({ ifFollowed: null, whatYouDid: null });
    expect(m.missedGain).toBeNull();
  });
});

describe('tradeOutcome', () => {
  it('buy gains when price rises; sell is signed negative of the move', () => {
    const m = computeMetrics(input({ trades: [trade({ id: 1 }), trade({ id: 2, side: 'sell' })] }));
    expect(m.tradeOutcome[1]).toBeCloseTo(0.1, 10);
    expect(m.tradeOutcome[2]).toBeCloseTo(-0.1, 10);
  });
  it('is null when the window is not complete', () => {
    expect(computeMetrics(input({ nDays: 15, trades: [trade({ id: 1 })] })).tradeOutcome[1]).toBeNull();
  });
});

describe('followThrough and missedGain', () => {
  it('= followed / (followed + against + ignored), pending excluded', () => {
    const m = computeMetrics(input({ recs: [rec({ id: 1, status: 'followed' }), rec({ id: 2, status: 'against' }), rec({ id: 3, status: 'ignored' }), rec({ id: 4, status: 'pending' })] }));
    expect(m.followThrough).toBeCloseTo(1 / 3, 10);
  });
  it('is null with no decided recommendations', () => {
    expect(computeMetrics(input({ recs: [rec({ id: 1, status: 'pending' })] })).followThrough).toBeNull();
    expect(computeMetrics(input({})).followThrough).toBeNull();
  });
  it('missedGain = mean if-followed return of ignored recs only', () => {
    const m = computeMetrics(input({ recs: [rec({ id: 1, status: 'ignored' }), rec({ id: 2, status: 'ignored', priceAtRec: 200 }), rec({ id: 3, status: 'followed' })] }));
    // +10% and -45% => mean -17.5%; followed one excluded
    expect(m.missedGain).toBeCloseTo((0.1 + (110 / 200 - 1)) / 2, 10);
  });
});

describe('guardrail', () => {
  const followedBuy = { recs: [rec({ id: 1, status: 'followed', tradeId: 1 })], trades: [trade({ id: 1 })] };
  it('passes when followed trades beat the index over the same window', () => {
    const g = computeMetrics(input({ ...followedBuy, indexEnd: 1050 })).guardrail;
    expect(g.followedRet).toBeCloseTo(0.1, 10);
    expect(g.indexRet).toBeCloseTo(0.05, 10);
    expect(g.pass).toBe(true);
  });
  it('fails when followed trades lag the index', () => {
    expect(computeMetrics(input({ ...followedBuy, indexEnd: 1200 })).guardrail.pass).toBe(false);
  });
  it('is null with no completed followed buy trades', () => {
    expect(computeMetrics(input({})).guardrail).toEqual({ followedRet: null, indexRet: null, pass: null });
    expect(computeMetrics(input({ ...followedBuy, nDays: 15 })).guardrail.pass).toBeNull();
  });
});

describe('getMetrics (database)', () => {
  it('loads rows for one market and computes', () => {
    const db = getDb(join(mkdtempSync(join(tmpdir(), 'stockai-')), 'm.db'));
    seed(db);
    const aapl = db.select().from(stocks).where(eq(stocks.ticker, 'AAPL')).get()!;
    const gspc = db.select().from(stocks).where(eq(stocks.ticker, '^GSPC')).get()!;
    for (let i = 0; i < 30; i++) {
      const row = (id: number, c: number) => ({ stockId: id, date: day(i), open: c, high: c, low: c, close: c, adjClose: c, volume: 1 });
      db.insert(dailyBars).values(row(aapl.id, i === 20 ? 110 : 100)).run();
      db.insert(dailyBars).values(row(gspc.id, i >= 20 ? 1050 : 1000)).run();
    }
    const t = db.insert(trades).values({ date: day(0), stockId: aapl.id, side: 'buy', qtyMicro: 1_000_000, price: 100, feeMinor: 0, source: 'app', createdAt: 'x' }).returning().get();
    const r = db.insert(recommendations).values({ source: 'suggestion', stockId: aapl.id, action: 'buy', priceAtRec: 100, recDate: day(0), status: 'followed', tradeId: t.id }).returning().get();

    const us = getMetrics(db, 'US');
    expect(us.followThrough).toBe(1);
    expect(us.whatIf[r.id].ifFollowed).toBeCloseTo(0.1, 10);
    expect(us.guardrail.pass).toBe(true);
    // other market sees nothing
    expect(getMetrics(db, 'MY').followThrough).toBeNull();
  });
});
