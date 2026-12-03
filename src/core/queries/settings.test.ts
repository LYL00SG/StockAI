import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { settings } from '../db/schema';
import { makeTestDb } from '../journal/test-db';
import { getFeeRule, getRiskParams, listMarketStocks, parseFeeRule, setFeeRule, setStockOnList } from './settings';

let db: Db;
beforeEach(() => {
  db = makeTestDb();
});

describe('fee rule', () => {
  it('defaults to 0% (seeded) and survives a missing or corrupt setting', () => {
    expect(getFeeRule(db, 'US')).toEqual({ kind: 'pct', bp: 0 });
    db.delete(settings).run();
    expect(getFeeRule(db, 'US')).toEqual({ kind: 'pct', bp: 0 });
    db.insert(settings).values({ key: 'fee:US', value: 'not json' }).run();
    expect(getFeeRule(db, 'US')).toEqual({ kind: 'pct', bp: 0 });
  });

  it('saves a percentage and a flat fee per market, independently', () => {
    setFeeRule(db, 'US', { kind: 'pct', bp: 25 });
    setFeeRule(db, 'MY', { kind: 'flat', minor: 800 });
    expect(getFeeRule(db, 'US')).toEqual({ kind: 'pct', bp: 25 });
    expect(getFeeRule(db, 'MY')).toEqual({ kind: 'flat', minor: 800 });
  });

  it('rejects nonsense', () => {
    for (const bad of [null, {}, { kind: 'pct', bp: -1 }, { kind: 'pct', bp: 10001 }, { kind: 'pct', bp: 1.5 }, { kind: 'flat', minor: -5 }, { kind: 'x' }]) {
      expect(() => parseFeeRule(bad)).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    }
    expect(getFeeRule(db, 'US')).toEqual({ kind: 'pct', bp: 0 }); // unchanged
  });
});

describe('risk params', () => {
  it('returns the PRD defaults, and ignores invalid overrides', () => {
    expect(getRiskParams(db, 'balanced')).toEqual({ maxPerStockBp: 2500, maxVolAnn: 0.4, cashBp: 1000 });
    db.insert(settings).values({ key: 'risk:balanced', value: JSON.stringify({ maxPerStockBp: -3, cashBp: 20000 }) }).run();
    expect(getRiskParams(db, 'balanced')).toEqual({ maxPerStockBp: 2500, maxVolAnn: 0.4, cashBp: 1000 });
  });

  it('merges a valid partial override, and allows removing the volatility cap with null', () => {
    db.insert(settings).values({ key: 'risk:conservative', value: JSON.stringify({ cashBp: 3000, maxVolAnn: null }) }).run();
    expect(getRiskParams(db, 'conservative')).toEqual({ maxPerStockBp: 1500, maxVolAnn: null, cashBp: 3000 });
  });
});

describe('stock list', () => {
  it('lists a market\'s seeded stocks without indexes', () => {
    const us = listMarketStocks(db, 'US');
    expect(us).toHaveLength(25);
    expect(us[0]).toEqual({ ticker: 'AAPL', name: 'Apple', sector: 'Information Technology', onList: true });
    expect(us.map((s) => s.ticker)).not.toContain('^GSPC');
    expect(listMarketStocks(db, 'MY')).toHaveLength(30);
  });

  it('toggles a stock off and on', () => {
    setStockOnList(db, 'AAPL', false);
    expect(listMarketStocks(db, 'US')[0].onList).toBe(false);
    setStockOnList(db, 'AAPL', true);
    expect(listMarketStocks(db, 'US')[0].onList).toBe(true);
  });

  it('rejects an unknown ticker and an index', () => {
    expect(() => setStockOnList(db, 'NOPE', false)).toThrowError(expect.objectContaining({ code: 'UNKNOWN_TICKER' }));
    expect(() => setStockOnList(db, '^GSPC', true)).toThrow(/index/);
  });
});
