import { readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { count, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { seed } from '../../../scripts/seed';
import { getDb } from '../db/client';
import { labelSnapshots, reasonCache, stocks } from '../db/schema';
import { StockAiError } from '../errors';
import type { MarketData } from '../market/market-data';
import { parseBars } from '../market/yahoo-mcp';
import { templateWriter } from '../reasons';
import type { ReasonWriter } from '../reasons/reason-writer';
import { getSetting } from './bars-repo';
import { isFetchGated, sessionCloseKey } from './gate';
import { getRefreshStatus, runRefresh, startRefresh, waitForRefresh } from './run-refresh';

const bars = (f: string) => parseBars(JSON.parse(readFileSync(`fixtures/yahoo/${f}.json`, 'utf8')).prices);
const FIX = { us: bars('AAPL-raw'), my: bars('1155.KL-raw'), gspc: bars('_GSPC-raw'), klse: bars('_KLSE-raw') };

function fakeMarketData(): MarketData & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async getDailyBars(symbol) {
      calls.push(symbol);
      if (symbol === '^GSPC') return FIX.gspc;
      if (symbol === '^KLSE') return FIX.klse;
      return symbol.endsWith('.KL') ? FIX.my : FIX.us;
    },
    async close() {},
  };
}

function freshDb() {
  const db = getDb(join(mkdtempSync(join(tmpdir(), 'stockai-')), 'test.db'));
  seed(db);
  return db;
}

// After the MY close (18:00 MYT) and before the US open: US last complete bar 2026-12-02, MY 2026-12-03.
const NOW = new Date('2026-12-03T10:00:00Z');

function writerSpy(): ReasonWriter & { calls: number } {
  const w = { calls: 0, write: async (...a: Parameters<ReasonWriter['write']>) => (w.calls++, templateWriter.write(...a)) };
  return w;
}

describe('fetch gate', () => {
  it('session close is the last weekday close that has passed', () => {
    // Wed 2026-12-02 09:00 ET (before US open) -> Tue close
    expect(sessionCloseKey('US', new Date('2026-12-02T14:00:00Z'))).toBe('2026-12-01 16:30');
    // Sat -> Fri close
    expect(sessionCloseKey('MY', new Date('2026-12-05T04:00:00Z'))).toBe('2026-12-04 17:30');
    // Mon morning -> previous Fri
    expect(sessionCloseKey('US', new Date('2026-12-07T14:00:00Z'))).toBe('2026-12-04 16:30');
  });

  it('is gated only when fetched after the most recent close', () => {
    const now = new Date('2026-12-02T14:00:00Z'); // Wed 09:00 ET
    expect(isFetchGated('US', null, now)).toBe(false);
    expect(isFetchGated('US', '2026-12-01T22:00:00Z', now)).toBe(true); // Tue 17:00 ET, after close
    expect(isFetchGated('US', '2026-12-01T15:00:00Z', now)).toBe(false); // Tue 10:00 ET, before close
    expect(isFetchGated('US', 'garbage', now)).toBe(false);
  });
});

describe('runRefresh', () => {
  it('fetches, labels, and caches one reason per labelled stock', async () => {
    const db = freshDb();
    const md = fakeMarketData();
    const writer = writerSpy();
    const asOf = await runRefresh(db, { marketData: async () => md, reasons: writer, now: NOW, gapMs: 0 });

    expect(asOf).toEqual({ US: '2026-12-02', MY: '2026-12-03' });
    expect(md.calls.length).toBe(57);
    const snaps = db.select({ n: count() }).from(labelSnapshots).get()!.n;
    expect(snaps).toBe(55); // 25 US + 30 MY, all have >210 bars in the fixtures
    expect(db.select({ n: count() }).from(reasonCache).get()!.n).toBe(55);
    expect(writer.calls).toBe(2); // one batched call per market
    expect(getSetting(db, 'lastFetchAt:US')).toBe(NOW.toISOString());
    const aapl = db.select().from(stocks).where(eq(stocks.ticker, 'AAPL')).get()!;
    expect(db.select().from(labelSnapshots).where(eq(labelSnapshots.stockId, aapl.id)).get()!.tradeDate).toBe('2026-12-02');
  });

  it('never labels from the unfinished US session', async () => {
    const db = freshDb();
    // 09:30 ET on 2026-12-03: a 12-03 US bar would be partial
    const during = new Date('2026-12-03T15:00:00Z');
    const md = fakeMarketData();
    md.getDailyBars = async (s) => (s.startsWith('^') || !s.endsWith('.KL') ? [...FIX.us, { ...FIX.us.at(-1)!, date: '2026-12-03' }] : FIX.my);
    const asOf = await runRefresh(db, { marketData: async () => md, reasons: templateWriter, now: during, gapMs: 0 });
    expect(asOf.US).toBe('2026-12-02');
  });

  it('a second run makes no market-data call and no writer call', async () => {
    const db = freshDb();
    await runRefresh(db, { marketData: async () => fakeMarketData(), reasons: templateWriter, now: NOW, gapMs: 0 });
    const factory = vi.fn(async () => fakeMarketData());
    const writer = writerSpy();
    await runRefresh(db, { marketData: factory, reasons: writer, now: NOW, gapMs: 0 });
    expect(factory).not.toHaveBeenCalled();
    expect(writer.calls).toBe(0);
  });

  it('keeps going when a symbol fails, and retries next time if most failed', async () => {
    const db = freshDb();
    const md = fakeMarketData();
    md.getDailyBars = async (s) => {
      if (s === 'AAPL') throw new StockAiError('MARKET_DATA', 'NO_DATA');
      return s.endsWith('.KL') || s === '^KLSE' ? FIX.my : FIX.us;
    };
    const asOf = await runRefresh(db, { marketData: async () => md, reasons: templateWriter, now: NOW, gapMs: 0 });
    expect(asOf.MY).not.toBeNull();
    expect(getSetting(db, 'lastFetchAt:US')).not.toBeNull(); // 1 failure of 26 is fine

    const db2 = freshDb();
    const bad = fakeMarketData();
    bad.getDailyBars = async () => {
      throw new StockAiError('MARKET_DATA', 'UPSTREAM_ERROR');
    };
    await runRefresh(db2, { marketData: async () => bad, reasons: templateWriter, now: NOW, gapMs: 0 });
    expect(getSetting(db2, 'lastFetchAt:US')).toBeNull(); // retried on next open
  });

  it('closes the market-data client even when fetching blows up', async () => {
    const db = freshDb();
    const md = fakeMarketData();
    const close = vi.fn(async () => {});
    md.close = close;
    md.getDailyBars = async () => FIX.us;
    await runRefresh(db, { marketData: async () => md, reasons: templateWriter, now: NOW, gapMs: 0 });
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('startRefresh (single flight)', () => {
  it('two concurrent starts make one fetch', async () => {
    const db = freshDb();
    const factory = vi.fn(async () => fakeMarketData());
    const deps = { marketData: factory, reasons: templateWriter, now: NOW, gapMs: 0 };
    const a = startRefresh(db, deps);
    const b = startRefresh(db, deps);
    expect(a).toBe(b);
    await waitForRefresh();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(getRefreshStatus().state).toBe('done');
    expect(getRefreshStatus().dataAsOf.US).toBe('2026-12-02');
  });

  it('reports an error status when the price source cannot start', async () => {
    const db = freshDb();
    startRefresh(db, {
      marketData: async () => {
        throw new StockAiError('MARKET_DATA', 'uvx not found');
      },
      reasons: templateWriter,
      now: NOW,
      gapMs: 0,
    });
    await waitForRefresh();
    const s = getRefreshStatus();
    expect(s.state).toBe('error');
    expect(s.error).toMatch(/uvx not found/);
  });
});
