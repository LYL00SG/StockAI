import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { getHoldings, heldQtyMicro, heldStockIds } from './holdings';
import { addBars, makeTestDb, stockIdOf } from './test-db';
import { recordTrade, type TradeInput } from './trades-repo';

const MICRO = 1_000_000;
const NOW = new Date('2026-12-03T10:00:00Z');

let db: Db;
beforeEach(() => {
  db = makeTestDb();
});

const trade = (over: Partial<TradeInput>) =>
  recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: MICRO, price: 100, date: '2026-12-01', source: 'app', ...over }, NOW);

describe('getHoldings', () => {
  it('is empty with no trades', () => {
    expect(getHoldings(db, 'US')).toMatchObject({ holdings: [], totalValueMinor: 0, totalCostMinor: 0, returnPct: null, indexReturnPct: null, firstTradeDate: null, sectorWarnings: [] });
  });

  it('average cost, partial sell, market value and return (hand-checked)', () => {
    // buy 2 @100, buy 2 @200 -> 4 shares, cost 600, avg 150. Sell 1 @250 -> 3 shares, cost 450 (avg stays 150).
    trade({ qtyMicro: 2 * MICRO, price: 100, date: '2026-12-01' });
    trade({ qtyMicro: 2 * MICRO, price: 200, date: '2026-12-02' });
    trade({ side: 'sell', qtyMicro: MICRO, price: 250, date: '2026-12-02' });
    addBars(db, 'AAPL', { '2026-12-01': 100, '2026-12-02': 300 });

    const h = getHoldings(db, 'US');
    expect(h.holdings).toHaveLength(1);
    expect(h.holdings[0]).toMatchObject({
      ticker: 'AAPL',
      qtyMicro: 3 * MICRO,
      costBasisMinor: 45_000,
      lastPrice: 300,
      marketValueMinor: 90_000, // 3 shares x 300.00
    });
    expect(h.holdings[0].avgCostPrice).toBeCloseTo(150, 6);
    expect(h.holdings[0].returnPct).toBeCloseTo(1.0, 9); // 90000 / 45000 - 1
    expect(h).toMatchObject({ totalCostMinor: 45_000, totalValueMinor: 90_000, firstTradeDate: '2026-12-01' });
    expect(h.returnPct).toBeCloseTo(1.0, 9);
  });

  it('fees go into the cost basis', () => {
    trade({ price: 100, feeMinor: 50 }); // 1 share, 100.00 + 0.50 fee
    addBars(db, 'AAPL', { '2026-12-02': 100 });
    const h = getHoldings(db, 'US').holdings[0];
    expect(h.costBasisMinor).toBe(10_050);
    expect(h.avgCostPrice).toBeCloseTo(100.5, 9);
  });

  it('fractional quantities work', () => {
    trade({ ticker: '1155.KL', qtyMicro: 37_500_000, price: 10 });
    addBars(db, '1155.KL', { '2026-12-02': 12 });
    const h = getHoldings(db, 'MY').holdings[0];
    expect(h.qtyMicro).toBe(37_500_000);
    expect(h.costBasisMinor).toBe(37_500); // 37.5 x 10.00 = 375.00 -> 37500 sen
    expect(h.marketValueMinor).toBe(45_000);
  });

  it('a sell of everything removes the holding; a later buy starts a fresh cost basis', () => {
    trade({ qtyMicro: MICRO, price: 100, date: '2026-12-01' });
    trade({ side: 'sell', qtyMicro: MICRO, price: 120, date: '2026-12-02' });
    expect(getHoldings(db, 'US').holdings).toEqual([]);
    trade({ qtyMicro: MICRO, price: 300, date: '2026-12-03' });
    addBars(db, 'AAPL', { '2026-12-03': 300 });
    expect(getHoldings(db, 'US').holdings[0].costBasisMinor).toBe(30_000);
  });

  it('keeps the two markets apart', () => {
    trade({ ticker: 'AAPL' });
    trade({ ticker: '1155.KL' });
    expect(getHoldings(db, 'US').holdings.map((h) => h.ticker)).toEqual(['AAPL']);
    expect(getHoldings(db, 'MY').holdings.map((h) => h.ticker)).toEqual(['1155.KL']);
  });

  it('market value is null (not zero) when we have no bars yet', () => {
    trade({});
    const h = getHoldings(db, 'US');
    expect(h.holdings[0]).toMatchObject({ lastPrice: null, marketValueMinor: null, returnPct: null });
    expect(h.returnPct).toBeNull();
  });

  it('index return runs from the first trade date to the latest index bar (hand-checked)', () => {
    trade({ date: '2026-12-01' });
    addBars(db, 'AAPL', { '2026-12-02': 110 });
    addBars(db, '^GSPC', { '2026-11-30': 3900, '2026-12-01': 4000, '2026-12-02': 4400 });
    expect(getHoldings(db, 'US').indexReturnPct).toBeCloseTo(0.1, 9);
  });

  it('index start falls forward to the next bar when the trade date was not a bar day', () => {
    trade({ date: '2026-11-29' }); // a Sunday
    addBars(db, 'AAPL', { '2026-12-02': 110 });
    addBars(db, '^GSPC', { '2026-11-27': 3000, '2026-11-30': 4000, '2026-12-02': 4400 });
    expect(getHoldings(db, 'US').indexReturnPct).toBeCloseTo(0.1, 9);
  });

  it('warns when one sector is above 40% of the holdings value (PRD story 9)', () => {
    // AAPL and MSFT are both Information Technology; WMT is Consumer Staples
    trade({ ticker: 'AAPL' });
    trade({ ticker: 'MSFT' });
    trade({ ticker: 'WMT' });
    addBars(db, 'AAPL', { '2026-12-02': 100 });
    addBars(db, 'MSFT', { '2026-12-02': 100 });
    addBars(db, 'WMT', { '2026-12-02': 100 });
    const h = getHoldings(db, 'US');
    expect(h.sectorWarnings).toEqual([{ sector: 'Information Technology', shareBp: 6666 }]);
  });

  it('no sector warning when spread out', () => {
    trade({ ticker: 'AAPL' });
    trade({ ticker: 'WMT' });
    trade({ ticker: 'XOM' });
    for (const t of ['AAPL', 'WMT', 'XOM']) addBars(db, t, { '2026-12-02': 100 });
    expect(getHoldings(db, 'US').sectorWarnings).toEqual([]);
  });
});

describe('heldQtyMicro and heldStockIds', () => {
  it('net quantity across buys and sells', () => {
    trade({ qtyMicro: 5 * MICRO });
    trade({ side: 'sell', qtyMicro: 2 * MICRO, date: '2026-12-02' });
    expect(heldQtyMicro(db, stockIdOf(db, 'AAPL'))).toBe(3 * MICRO);
    expect(heldQtyMicro(db, stockIdOf(db, 'MSFT'))).toBe(0);
  });

  it('heldStockIds lists only positive positions of that market', () => {
    trade({ ticker: 'AAPL' });
    trade({ ticker: 'MSFT' });
    trade({ ticker: 'MSFT', side: 'sell', date: '2026-12-02' });
    trade({ ticker: '1155.KL' });
    expect([...heldStockIds(db, 'US')]).toEqual([stockIdOf(db, 'AAPL')]);
    expect([...heldStockIds(db, 'MY')]).toEqual([stockIdOf(db, '1155.KL')]);
  });
});
