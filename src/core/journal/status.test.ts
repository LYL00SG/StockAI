import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { recommendations, trades } from '../db/schema';
import { createLabelFlipRecs, updateRecommendationStatuses } from './status';
import { addBars, addRec, addSnapshot, makeTestDb, stockIdOf } from './test-db';
import { recordTrade } from './trades-repo';

const MICRO = 1_000_000;
// Weekdays only. addTradingDays(days, '2026-12-01', 3) = 2026-12-04.
const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'];

let db: Db;
beforeEach(() => {
  db = makeTestDb();
});

const rec = (id: number) => db.select().from(recommendations).where(eq(recommendations.id, id)).get()!;
const allRecs = () => db.select().from(recommendations).all();

/** Insert a trade straight into the table, so we test the status job on its own, apart from recordTrade. */
function insertTrade(ticker: string, side: 'buy' | 'sell', date: string, recommendationId: number | null): number {
  return db
    .insert(trades)
    .values({ date, stockId: stockIdOf(db, ticker), side, qtyMicro: MICRO, price: 100, feeMinor: 0, recommendationId, source: 'app', createdAt: `${date}T00:00:00Z` })
    .returning({ id: trades.id })
    .get().id;
}

describe('updateRecommendationStatuses', () => {
  it('fills in the 3-trading-day deadline once the calendar knows it', () => {
    const id = addRec(db, 'AAPL');
    updateRecommendationStatuses(db, 'US', DAYS.slice(0, 4), new Date('2026-12-02T10:00:00Z'));
    expect(rec(id)).toMatchObject({ deadlineDate: '2026-12-04', status: 'pending' });
  });

  it('leaves the deadline null while the calendar is too short', () => {
    const id = addRec(db, 'AAPL');
    updateRecommendationStatuses(db, 'US', DAYS.slice(0, 3), new Date('2026-12-03T10:00:00Z'));
    expect(rec(id)).toMatchObject({ deadlineDate: null, status: 'pending' });
  });

  it('linked trade on the same side -> followed', () => {
    const id = addRec(db, 'AAPL', { action: 'buy' });
    const tradeId = insertTrade('AAPL', 'buy', '2026-12-02', id);
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-08T10:00:00Z'));
    expect(rec(id)).toMatchObject({ status: 'followed', tradeId });
  });

  it('linked trade on the opposite side -> against', () => {
    const id = addRec(db, 'AAPL', { action: 'sell' });
    insertTrade('AAPL', 'buy', '2026-12-02', id);
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-08T10:00:00Z'));
    expect(rec(id).status).toBe('against');
  });

  it('a trade ON the deadline day still counts as followed', () => {
    const id = addRec(db, 'AAPL');
    insertTrade('AAPL', 'buy', '2026-12-04', id);
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-08T10:00:00Z'));
    expect(rec(id).status).toBe('followed');
  });

  it('no trade and the deadline day is over -> ignored (a later trading day exists)', () => {
    const id = addRec(db, 'AAPL');
    // now is far back, so only `days` can prove the deadline day is over: 2026-12-07 > 2026-12-04
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-01T10:00:00Z'));
    expect(rec(id)).toMatchObject({ status: 'ignored', deadlineDate: '2026-12-04' });
  });

  it('stays pending ON the deadline day itself (the user may still trade)', () => {
    const id = addRec(db, 'AAPL');
    updateRecommendationStatuses(db, 'US', DAYS.slice(0, 4), new Date('2026-12-04T15:00:00Z'));
    expect(rec(id).status).toBe('pending');
  });

  it('ignored once the market-local date passes the deadline, even without a newer bar (weekend open)', () => {
    const id = addRec(db, 'AAPL');
    // Sat 2026-12-05 in New York, but the last bar we hold is still the deadline day Fri... here 12-04
    updateRecommendationStatuses(db, 'US', DAYS.slice(0, 4), new Date('2026-12-05T15:00:00Z'));
    expect(rec(id).status).toBe('ignored');
  });

  it('never touches recommendations that are already settled', () => {
    const followed = addRec(db, 'AAPL', { status: 'followed', deadlineDate: '2026-12-04' });
    const ignored = addRec(db, 'AAPL', { status: 'ignored', deadlineDate: '2026-12-04' });
    insertTrade('AAPL', 'sell', '2026-12-02', ignored); // a late link must not flip an ignored rec
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-08T10:00:00Z'));
    expect(rec(followed).status).toBe('followed');
    expect(rec(ignored).status).toBe('ignored');
  });

  it('only handles the given market', () => {
    const us = addRec(db, 'AAPL');
    const my = addRec(db, '1155.KL');
    updateRecommendationStatuses(db, 'MY', DAYS, new Date('2026-12-08T10:00:00Z'));
    expect(rec(my).status).toBe('ignored');
    expect(rec(us).status).toBe('pending');
  });

  it('full lifecycle with recordTrade: record a trade, then the job leaves it followed', () => {
    const id = addRec(db, 'AAPL');
    recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-12-02', source: 'app' }, new Date('2026-12-03T10:00:00Z'));
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-08T10:00:00Z'));
    expect(rec(id).status).toBe('followed');
  });

  it('is safe to run twice', () => {
    const id = addRec(db, 'AAPL');
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-08T10:00:00Z'));
    updateRecommendationStatuses(db, 'US', DAYS, new Date('2026-12-08T10:00:00Z'));
    expect(rec(id).status).toBe('ignored');
  });
});

describe('createLabelFlipRecs', () => {
  /** AAPL held, with a raw close on each of the two days. */
  function setup(prev: 'buy' | 'hold' | 'sell', latest: 'buy' | 'hold' | 'sell') {
    recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-11-20', source: 'app' }, new Date('2026-12-03T10:00:00Z'));
    addBars(db, 'AAPL', { '2026-12-01': 150, '2026-12-02': 155.5 });
    addSnapshot(db, 'AAPL', '2026-12-01', prev);
    addSnapshot(db, 'AAPL', '2026-12-02', latest);
  }

  it('a held stock flipping to sell creates a sell recommendation at the raw close', () => {
    setup('hold', 'sell');
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs()).toHaveLength(1);
    expect(allRecs()[0]).toMatchObject({
      source: 'label_flip',
      action: 'sell',
      priceAtRec: 155.5,
      recDate: '2026-12-02',
      status: 'pending',
      deadlineDate: null,
      suggestionLineId: null,
    });
  });

  it('a flip to buy creates a buy recommendation', () => {
    setup('sell', 'buy');
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs().map((r) => r.action)).toEqual(['buy']);
  });

  it('a flip to hold creates nothing', () => {
    setup('buy', 'hold');
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs()).toEqual([]);
  });

  it('no change means no recommendation', () => {
    setup('sell', 'sell');
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs()).toEqual([]);
  });

  it('stocks you do not hold never get one', () => {
    addBars(db, 'MSFT', { '2026-12-02': 400 });
    addSnapshot(db, 'MSFT', '2026-12-01', 'hold');
    addSnapshot(db, 'MSFT', '2026-12-02', 'sell');
    recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-11-20', source: 'app' }, new Date('2026-12-03T10:00:00Z'));
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs()).toEqual([]);
  });

  it('a fully sold stock is no longer held', () => {
    setup('hold', 'sell');
    recordTrade(db, { ticker: 'AAPL', side: 'sell', qtyMicro: MICRO, price: 120, date: '2026-11-25', source: 'app' }, new Date('2026-12-03T10:00:00Z'));
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs()).toEqual([]);
  });

  it('does nothing without a previous snapshot, or without a raw bar for that day', () => {
    recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-11-20', source: 'app' }, new Date('2026-12-03T10:00:00Z'));
    addBars(db, 'AAPL', { '2026-12-02': 155.5 });
    addSnapshot(db, 'AAPL', '2026-12-02', 'sell'); // first ever snapshot
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs()).toEqual([]);

    addSnapshot(db, 'AAPL', '2026-12-03', 'buy'); // flip, but no bar on 12-03
    createLabelFlipRecs(db, 'US', '2026-12-03');
    expect(allRecs()).toEqual([]);
  });

  it('only looks at the given market', () => {
    setup('hold', 'sell');
    createLabelFlipRecs(db, 'MY', '2026-12-02');
    expect(allRecs()).toEqual([]);
  });

  it('is safe to run again for the same date (no duplicates)', () => {
    setup('hold', 'sell');
    createLabelFlipRecs(db, 'US', '2026-12-02');
    createLabelFlipRecs(db, 'US', '2026-12-02');
    expect(allRecs()).toHaveLength(1);
  });
});
