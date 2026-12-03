// DEMO data for presentations. Writes ONLY to a database whose file name contains "demo".
//   STOCKAI_DB_PATH=data/demo.db npx tsx scripts/seed-demo.ts
//
// What is real: every price bar (copied from data/stockai.db), the label history (the real label rule replayed
// day by day) and the AI reasons for the latest day.
// What is INVENTED: the suggestions, recommendations and trades. They are simulated by a seeded random generator
// (same output every run) through the app's own journal functions, so statuses, holdings and "what if" numbers
// are computed exactly as they would be for real use. Do not read the journal as anyone's real trading.
import Database from 'better-sqlite3';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { existsSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { lastCompletedDate, tradingDays } from '../src/core/calendar';
import { getDb } from '../src/core/db/client';
import {
  dailyBars,
  labelSnapshots,
  recommendations,
  settings,
  stocks,
  suggestionLines,
  suggestions,
  trades,
} from '../src/core/db/schema';
import { getHoldings } from '../src/core/journal/holdings';
import { createLabelFlipRecs, updateRecommendationStatuses } from '../src/core/journal/status';
import { recordTrade, trackSuggestionLine } from '../src/core/journal/trades-repo';
import { computeLabel } from '../src/core/labels/score';
import { getMetrics } from '../src/core/metrics';
import { buildPortfolio, type Candidate } from '../src/core/portfolio/build';
import { getRiskParams, setFeeRule } from '../src/core/queries/settings';
import { setSetting } from '../src/core/refresh/bars-repo';
import { MARKET_META, type Label, type Market, type RiskLevel, type SignalBreakdown } from '../src/core/types';

/** Trading days of simulated history. 30 (not 20) so the oldest recommendations have finished their 20-day "what if". */
const ACTIVITY_DAYS = 30;
const WARMUP_DAYS = 60; // label hysteresis settles before the first shown day
const SOURCE_DB = 'data/stockai.db';
const FEES_BP: Record<Market, number> = { US: 0, MY: 15 }; // commission-free US; about 0.15% on Bursa

/** Suggestions made during the demo history, as offsets from the first day. */
const SUGGESTION_PLAN: { market: Market; dayOffset: number; budgetMajor: number; risk: RiskLevel }[] = [
  { market: 'US', dayOffset: 0, budgetMajor: 5000, risk: 'balanced' },
  { market: 'US', dayOffset: 12, budgetMajor: 2000, risk: 'aggressive' },
  { market: 'US', dayOffset: 27, budgetMajor: 3000, risk: 'balanced' }, // recent, so some items are still pending
  { market: 'MY', dayOffset: 3, budgetMajor: 20000, risk: 'balanced' },
  { market: 'MY', dayOffset: 15, budgetMajor: 8000, risk: 'aggressive' },
  { market: 'MY', dayOffset: 27, budgetMajor: 10000, risk: 'balanced' },
];

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Result = { label: Label; score: number; signals: SignalBreakdown };

async function main() {
  const destPath = process.env.STOCKAI_DB_PATH ?? '';
  if (!destPath || !basename(destPath).toLowerCase().includes('demo')) {
    console.error('Refusing to run: set STOCKAI_DB_PATH to a file whose name contains "demo", e.g. data/demo.db');
    process.exit(1);
  }
  if (resolve(destPath) === resolve(SOURCE_DB)) {
    console.error('Refusing to write to the real database.');
    process.exit(1);
  }
  if (!existsSync(SOURCE_DB)) {
    console.error(`${SOURCE_DB} not found. Open the app once so it can fetch real prices first.`);
    process.exit(1);
  }

  // 1. Start from a copy of the real database (real bars, real latest labels and reasons).
  for (const f of [destPath, `${destPath}-wal`, `${destPath}-shm`]) if (existsSync(f)) rmSync(f);
  const src = new Database(SOURCE_DB, { readonly: true });
  await src.backup(destPath);
  src.close();

  const db = getDb(destPath);
  const now = new Date();

  // Keep the real latest-day labels so they match the copied AI reasons exactly.
  const realLatest = new Map<string, Map<number, Result>>(); // trade date -> stockId -> result
  for (const r of db.select().from(labelSnapshots).all()) {
    if (!realLatest.has(r.tradeDate)) realLatest.set(r.tradeDate, new Map());
    realLatest.get(r.tradeDate)!.set(r.stockId, { label: r.label as Label, score: r.score, signals: JSON.parse(r.signals) });
  }

  // 2. Wipe anything personal, then simulate.
  db.delete(trades).run();
  db.delete(recommendations).run();
  db.delete(suggestionLines).run();
  db.delete(suggestions).run();
  db.delete(labelSnapshots).run();
  db.delete(settings).where(inArray(settings.key, ['lastVisit:US', 'lastVisit:MY'])).run();
  for (const m of ['US', 'MY'] as const) setFeeRule(db, m, { kind: 'pct', bp: FEES_BP[m] });

  const summary: string[] = [];
  for (const [mi, market] of (['US', 'MY'] as const).entries()) {
    const rng = mulberry32(20260 + mi);
    const index = db.select().from(stocks).where(eq(stocks.ticker, MARKET_META[market].index)).get();
    if (!index) throw new Error(`index ${MARKET_META[market].index} missing`);
    const allDays = tradingDays(db.select({ d: dailyBars.date }).from(dailyBars).where(eq(dailyBars.stockId, index.id)).orderBy(asc(dailyBars.date)).all().map((r) => r.d));
    const lastDate = lastCompletedDate(market, allDays, now);
    if (!lastDate) throw new Error(`no completed trading day for ${market}`);
    const days = allDays.filter((d) => d <= lastDate);
    const N = days.length;
    const first = N - ACTIVITY_DAYS; // first day of simulated activity
    if (first < 1) throw new Error('not enough price history');

    const listed = db.select().from(stocks).where(and(eq(stocks.market, market), eq(stocks.onList, true), eq(stocks.isIndex, false))).orderBy(asc(stocks.id)).all();
    const byId = new Map(listed.map((s) => [s.id, s]));

    // 3. Replay the real label rule day by day (hysteresis chained from a warm-up period).
    const closeOn = new Map<number, Map<string, number>>();
    const labelOn = new Map<number, Map<string, Result>>();
    for (const s of listed) {
      const bars = db.select({ d: dailyBars.date, c: dailyBars.close, a: dailyBars.adjClose }).from(dailyBars).where(eq(dailyBars.stockId, s.id)).orderBy(asc(dailyBars.date)).all();
      const idx = new Map(bars.map((b, i) => [b.d, i]));
      closeOn.set(s.id, new Map(bars.map((b) => [b.d, b.c])));
      const adj = bars.map((b) => b.a);
      const labels = new Map<string, Result>();
      let prev: Label | null = null;
      for (let k = Math.max(0, first - WARMUP_DAYS); k < N; k++) {
        const d = days[k];
        const bi = idx.get(d);
        if (bi === undefined) continue;
        const res: Result | null = k === N - 1 ? (realLatest.get(d)?.get(s.id) ?? computeLabel(adj.slice(0, bi + 1), prev)) : computeLabel(adj.slice(0, bi + 1), prev);
        if (!res) continue;
        prev = res.label;
        labels.set(d, res);
        if (k >= first) {
          db.insert(labelSnapshots).values({ stockId: s.id, tradeDate: d, label: res.label, score: res.score, signals: JSON.stringify(res.signals) }).run();
        }
      }
      labelOn.set(s.id, labels);
    }

    const makeSuggestion = (i: number, budgetMajor: number, risk: RiskLevel): number[] => {
      const d = days[i];
      const candidates: Candidate[] = [];
      for (const s of listed) {
        const res = labelOn.get(s.id)?.get(d);
        const price = closeOn.get(s.id)?.get(d);
        if (!res || !price) continue;
        candidates.push({ stockId: s.id, ticker: s.ticker, sector: s.sector, price, vol60Ann: res.signals.values.vol60Ann, label: res.label });
      }
      const fee = { kind: 'pct', bp: FEES_BP[market] } as const;
      const budgetMinor = Math.round(budgetMajor * 100);
      const r = buildPortfolio({ budgetMinor, risk: getRiskParams(db, risk), fee, candidates });
      const label = { conservative: 'Conservative', balanced: 'Balanced', aggressive: 'Aggressive' }[risk];
      const cashPct = Math.round((r.cashMinor / budgetMinor) * 100);
      const sug = db
        .insert(suggestions)
        .values({
          createdAt: new Date(`${d}T14:00:00Z`).toISOString(),
          tradeDate: d,
          market,
          budgetMinor,
          risk,
          feeRule: JSON.stringify(fee),
          cashMinor: r.cashMinor,
          summary: r.lines.length === 0 ? `No Buy stocks fit the ${label} rules that day, so everything stays as cash.` : `${r.lines.length} Buy stocks, ${cashPct}% kept as cash (${label}).`,
        })
        .returning({ id: suggestions.id })
        .get();
      const lineIds: number[] = [];
      for (const l of r.lines) {
        const row = db
          .insert(suggestionLines)
          .values({ suggestionId: sug.id, stockId: l.stockId, weightBp: l.weightBp, qtyMicro: l.qtyMicro, price: l.price, costMinor: l.costMinor, feeMinor: l.feeMinor, tracked: false })
          .returning({ id: suggestionLines.id })
          .get();
        lineIds.push(row.id);
      }
      return lineIds;
    };

    // 4. Day by day: suggest, track, react, settle.
    const plan = new Map<number, { kind: 'follow' | 'against' | 'ignore'; execIdx: number }>();
    const lineQty = new Map<number, number>(); // recommendation id -> suggested qty (micro)
    let tradeCount = 0;

    for (let i = first; i < N; i++) {
      const d = days[i];
      const nowD = new Date(`${d}T14:00:00Z`);

      for (const p of SUGGESTION_PLAN.filter((x) => x.market === market && first + x.dayOffset === i)) {
        for (const lineId of makeSuggestion(i, p.budgetMajor, p.risk)) {
          if (rng() < 0.9) {
            const { recommendationId } = trackSuggestionLine(db, lineId);
            const line = db.select().from(suggestionLines).where(eq(suggestionLines.id, lineId)).get()!;
            lineQty.set(recommendationId, line.qtyMicro);
          }
        }
      }

      createLabelFlipRecs(db, market, d);

      const marketStockIds = listed.map((s) => s.id);
      const pending = db.select().from(recommendations).where(and(eq(recommendations.status, 'pending'), inArray(recommendations.stockId, marketStockIds))).orderBy(asc(recommendations.id)).all();
      for (const rec of pending) {
        if (!plan.has(rec.id)) {
          const roll = rng();
          const kind = roll < 0.65 ? 'follow' : roll < 0.8 ? 'against' : 'ignore';
          plan.set(rec.id, { kind, execIdx: i + Math.floor(rng() * 3) });
        }
        const p = plan.get(rec.id)!;
        if (p.kind === 'ignore' || p.execIdx !== i) continue;

        const stock = byId.get(rec.stockId)!;
        const close = closeOn.get(stock.id)?.get(d);
        if (!close) continue;
        const held = getHoldings(db, market).holdings.find((h) => h.stockId === stock.id)?.qtyMicro ?? 0;
        const action = rec.action as 'buy' | 'sell';
        const side: 'buy' | 'sell' = p.kind === 'follow' ? action : action === 'buy' ? 'sell' : 'buy';
        let qty: number;
        if (rec.source === 'suggestion') qty = side === 'buy' ? (lineQty.get(rec.id) ?? 0) : Math.floor(held * 0.5);
        else if (side === 'sell') qty = p.kind === 'follow' ? held : Math.floor(held * 0.5);
        else qty = Math.floor(held * (p.kind === 'follow' ? 0.2 : 0.1));
        if (side === 'sell') qty = Math.min(qty, held);
        if (qty <= 0) continue; // nothing to sell or add: stays unacted, so it settles as ignored

        const price = Number((close * (1 + (rng() - 0.5) * 0.002)).toFixed(market === 'MY' ? 3 : 2));
        const feeMinor = Math.floor((qty / 1e6) * price * 100 * (FEES_BP[market] / 10000));
        recordTrade(db, { ticker: stock.ticker, side, qtyMicro: qty, price, date: d, feeMinor, recommendationId: rec.id, source: 'app' }, nowD);
        tradeCount++;
      }

      updateRecommendationStatuses(db, market, days.slice(0, i + 1), nowD);
    }

    // The banner shows label changes since the last visit: pretend the last visit was 4 trading days ago.
    setSetting(db, `lastVisit:${market}`, `${days[N - 5]}T12:00:00.000Z`);
    setSetting(db, `lastFetchAt:${market}`, now.toISOString()); // keeps the demo from refetching prices on open

    const recs = db.select().from(recommendations).where(inArray(recommendations.stockId, listed.map((s) => s.id))).all();
    const by = (s: string) => recs.filter((r) => r.status === s).length;
    const h = getHoldings(db, market);
    const m = getMetrics(db, market);
    const flips = recs.filter((r) => r.source === 'label_flip').length;
    summary.push(
      `${market}: ${days[first]} to ${days[N - 1]} (${ACTIVITY_DAYS} trading days) | recommendations ${recs.length} (followed ${by('followed')}, against ${by('against')}, ignored ${by('ignored')}, pending ${by('pending')}; ${flips} from label changes) | trades ${tradeCount} | holdings ${h.holdings.length}, return ${h.returnPct === null ? 'n/a' : (h.returnPct * 100).toFixed(1) + '%'} vs index ${h.indexReturnPct === null ? 'n/a' : (h.indexReturnPct * 100).toFixed(1) + '%'} | follow-through ${m.followThrough === null ? 'n/a' : Math.round(m.followThrough * 100) + '%'}, missed gain ${m.missedGain === null ? 'n/a' : (m.missedGain * 100).toFixed(1) + '%'}, guardrail ${m.guardrail.pass === null ? 'n/a' : m.guardrail.pass ? 'pass' : 'fail'}`,
    );
  }

  console.error(`[stockai:demo] wrote ${destPath}`);
  for (const s of summary) console.error(`[stockai:demo] ${s}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

