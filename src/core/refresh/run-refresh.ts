import { and, desc, eq, lt } from 'drizzle-orm';
import { lastCompletedDate, tradingDays } from '../calendar';
import type { Db } from '../db/client';
import { labelSnapshots, reasonCache, stocks } from '../db/schema';
import { createLabelFlipRecs, updateRecommendationStatuses } from '../journal/status';
import { computeLabel } from '../labels/score';
import type { MarketData } from '../market/market-data';
import type { ReasonInput, ReasonWriter } from '../reasons/reason-writer';
import type { Label, Market, RefreshStatus } from '../types';
import { MARKET_META } from '../types';
import { adjClosesUpTo, barDates, getSetting, lastBarDate, setSetting, upsertBars } from './bars-repo';
import { isFetchGated } from './gate';

const MARKETS: Market[] = ['US', 'MY'];
const CONCURRENCY = 4;
const GAP_MS = 250;

export interface RefreshDeps {
  marketData: () => Promise<MarketData>;
  reasons: ReasonWriter;
  now: Date;
  /** Test hook: skip the politeness delay between Yahoo calls. */
  gapMs?: number;
}

type StockRow = typeof stocks.$inferSelect;

const log = (msg: string) => console.error(`[stockai:refresh] ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 5y on first sight; otherwise 1y, which also refreshes adjClose (revised after dividends/splits). */
function periodFor(db: Db, stockId: number): '1y' | '5y' {
  return lastBarDate(db, stockId) ? '1y' : '5y';
}

async function fetchMarket(
  db: Db,
  md: MarketData,
  market: Market,
  gapMs: number,
  onStep: (s: string) => void,
): Promise<{ ok: number; failed: number }> {
  const rows = db
    .select()
    .from(stocks)
    .where(eq(stocks.market, market))
    .all()
    .filter((s) => s.onList || s.isIndex);
  let ok = 0;
  let failed = 0;
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const s = rows[next++];
      try {
        upsertBars(db, s.id, await md.getDailyBars(s.ticker, periodFor(db, s.id)));
        ok++;
      } catch (e) {
        failed++;
        log(`${s.ticker}: ${(e as Error).message}`);
      }
      onStep(`Fetching ${market} prices ${ok + failed}/${rows.length}`);
      if (gapMs > 0) await sleep(gapMs);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker));
  return { ok, failed };
}

function indexOf(db: Db, market: Market): StockRow | undefined {
  return db.select().from(stocks).where(eq(stocks.ticker, MARKET_META[market].index)).get();
}

/** Compute and store label snapshots for one market. Returns the trade date and what it labelled. */
function labelMarket(db: Db, market: Market, now: Date) {
  const index = indexOf(db, market);
  if (!index) return null;
  const dates = barDates(db, index.id);
  const td = lastCompletedDate(market, dates, now);
  if (!td) return null;
  const labelled: { stock: StockRow; label: Label; score: number; signals: ReasonInput['signals'] }[] = [];
  for (const s of db.select().from(stocks).where(and(eq(stocks.market, market), eq(stocks.onList, true), eq(stocks.isIndex, false))).all()) {
    const prevRow = db
      .select()
      .from(labelSnapshots)
      .where(and(eq(labelSnapshots.stockId, s.id), lt(labelSnapshots.tradeDate, td)))
      .orderBy(desc(labelSnapshots.tradeDate))
      .get();
    const res = computeLabel(adjClosesUpTo(db, s.id, td), (prevRow?.label as Label | undefined) ?? null);
    if (!res) continue; // not enough history: no snapshot, UI shows "not enough history"
    db.insert(labelSnapshots)
      .values({ stockId: s.id, tradeDate: td, label: res.label, score: res.score, signals: JSON.stringify(res.signals) })
      .onConflictDoUpdate({
        target: [labelSnapshots.stockId, labelSnapshots.tradeDate],
        set: { label: res.label, score: res.score, signals: JSON.stringify(res.signals) },
      })
      .run();
    labelled.push({ stock: s, label: res.label, score: res.score, signals: res.signals });
  }
  return { td, days: tradingDays(dates), labelled };
}

async function writeReasons(
  db: Db,
  reasons: ReasonWriter,
  market: Market,
  td: string,
  labelled: NonNullable<ReturnType<typeof labelMarket>>['labelled'],
): Promise<void> {
  if (labelled.length === 0) return;
  const cached = new Map(db.select().from(reasonCache).all().map((r) => [r.stockId, r.tradeDate]));
  if (labelled.every((l) => cached.get(l.stock.id) === td)) return; // today's reasons already cached
  const items: ReasonInput[] = labelled.map((l) => ({ ticker: l.stock.ticker, name: l.stock.name, label: l.label, score: l.score, signals: l.signals }));
  const out = await reasons.write(market, td, items);
  const byTicker = new Map(out.map((o) => [o.ticker, o]));
  db.transaction((tx) => {
    for (const l of labelled) {
      const o = byTicker.get(l.stock.ticker);
      if (!o) continue;
      tx.insert(reasonCache)
        .values({ stockId: l.stock.id, tradeDate: td, text: o.text, source: o.source })
        .onConflictDoUpdate({ target: reasonCache.stockId, set: { tradeDate: td, text: o.text, source: o.source } })
        .run();
    }
  });
}

/** One full refresh. Not single-flight on its own: use startRefresh for that. */
export async function runRefresh(db: Db, deps: RefreshDeps, onStep: (step: string) => void = () => {}): Promise<Record<Market, string | null>> {
  const { now } = deps;

  // 0. Per-market fetch gate: skip Yahoo (and uvx) entirely when data is fresh since the last close.
  const toFetch = MARKETS.filter((m) => !isFetchGated(m, getSetting(db, `lastFetchAt:${m}`), now));
  if (toFetch.length === 0) log('fetch gated: prices already fetched since the last close');

  // 1. Fetch bars. The client is closed in finally.
  if (toFetch.length > 0) {
    onStep('Starting price source');
    const md = await deps.marketData();
    try {
      for (const m of toFetch) {
        const { ok, failed } = await fetchMarket(db, md, m, deps.gapMs ?? GAP_MS, onStep);
        // Only mark the market fetched if most symbols worked, so a bad run is retried on the next open.
        if (ok > failed) setSetting(db, `lastFetchAt:${m}`, now.toISOString());
        else log(`${m}: ${failed} of ${ok + failed} fetches failed; will retry on next open`);
      }
    } finally {
      await md.close();
    }
  }

  // 2-4. Per market: labels, journal hooks, reasons.
  const dataAsOf: Record<Market, string | null> = { US: null, MY: null };
  for (const m of MARKETS) {
    onStep(`Labelling ${m} stocks`);
    const r = labelMarket(db, m, now);
    if (!r) continue;
    dataAsOf[m] = r.td;
    createLabelFlipRecs(db, m, r.td);
    updateRecommendationStatuses(db, m, r.days);
    onStep(`Writing ${m} reasons`);
    await writeReasons(db, deps.reasons, m, r.td, r.labelled);
  }
  return dataAsOf;
}

// ---- single flight + status -------------------------------------------------------------

const g = globalThis as unknown as { __stockaiRefresh?: Promise<void> | null; __stockaiRefreshStatus?: RefreshStatus };

const idle = (): RefreshStatus => ({ state: 'idle', step: '', startedAt: null, finishedAt: null, error: null, dataAsOf: { US: null, MY: null } });

export function getRefreshStatus(): RefreshStatus {
  return (g.__stockaiRefreshStatus ??= idle());
}

/** Starts a refresh unless one is already running (single flight). Never rejects; read status via getRefreshStatus. */
export function startRefresh(db: Db, deps: RefreshDeps): RefreshStatus {
  if (g.__stockaiRefresh) return getRefreshStatus();
  const prev = getRefreshStatus();
  const status: RefreshStatus = { ...idle(), dataAsOf: prev.dataAsOf, state: 'running', step: 'Starting', startedAt: new Date().toISOString() };
  g.__stockaiRefreshStatus = status;
  g.__stockaiRefresh = (async () => {
    try {
      status.dataAsOf = await runRefresh(db, deps, (s) => (status.step = s));
      status.state = 'done';
      status.step = 'Done';
    } catch (e) {
      status.state = 'error';
      status.error = (e as Error).message;
      log(`failed: ${status.error}`);
    } finally {
      status.finishedAt = new Date().toISOString();
      g.__stockaiRefresh = null;
    }
  })();
  return status;
}

/** Resolves when any in-flight refresh settles. For tests and callers that want to wait. */
export async function waitForRefresh(): Promise<void> {
  await g.__stockaiRefresh;
}
