// Spike S3 (sanity check only): replay the label rule over stored history and report label mix,
// run lengths and forward returns. Does NOT tune thresholds (full sweep deferred).
// Run: npx tsx scripts/label-sanity.ts   (needs a refreshed data/stockai.db)
import { and, asc, eq } from 'drizzle-orm';
import { getDb } from '../src/core/db/client';
import { dailyBars, stocks } from '../src/core/db/schema';
import { computeLabel, MIN_BARS } from '../src/core/labels/score';
import type { Label } from '../src/core/types';

const REPLAY_DAYS = 504; // ~2 years
const FORWARD = 20;

export interface Analysis {
  observations: number;
  share: Record<Label, number>;
  medianRun: number;
  avgFwd: Record<Label, number | null>;
  pass: { medianRun: boolean; maxShare: boolean; buyBeatsOthers: boolean; all: boolean };
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** `series`: one array of chronological adjusted closes per stock. */
export function analyse(series: number[][]): Analysis {
  const counts: Record<Label, number> = { buy: 0, hold: 0, sell: 0 };
  const fwdSum: Record<Label, number> = { buy: 0, hold: 0, sell: 0 };
  const fwdN: Record<Label, number> = { buy: 0, hold: 0, sell: 0 };
  const runs: number[] = [];

  for (const closes of series) {
    const start = Math.max(MIN_BARS, closes.length - REPLAY_DAYS);
    let prev: Label | null = null;
    let run = 0;
    for (let t = start; t < closes.length; t++) {
      const res = computeLabel(closes.slice(0, t + 1), prev);
      if (!res) continue;
      counts[res.label]++;
      if (t + FORWARD < closes.length) {
        fwdSum[res.label] += closes[t + FORWARD] / closes[t] - 1;
        fwdN[res.label]++;
      }
      if (res.label === prev) run++;
      else {
        if (prev) runs.push(run);
        run = 1;
      }
      prev = res.label;
    }
    if (prev) runs.push(run);
  }

  const total = counts.buy + counts.hold + counts.sell;
  const share = { buy: counts.buy / (total || 1), hold: counts.hold / (total || 1), sell: counts.sell / (total || 1) };
  const avg = (l: Label) => (fwdN[l] ? fwdSum[l] / fwdN[l] : null);
  const avgFwd = { buy: avg('buy'), hold: avg('hold'), sell: avg('sell') };
  const medianRun = median(runs);
  const maxShare = Math.max(share.buy, share.hold, share.sell) <= 0.7;
  const buyBeatsOthers = avgFwd.buy !== null && avgFwd.buy >= Math.max(avgFwd.hold ?? -Infinity, avgFwd.sell ?? -Infinity);
  const medianOk = medianRun >= 10;
  return { observations: total, share, medianRun, avgFwd, pass: { medianRun: medianOk, maxShare, buyBeatsOthers, all: medianOk && maxShare && buyBeatsOthers } };
}

const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(2)}%`);

if (process.argv[1] && /label-sanity\.ts$/.test(process.argv[1].replaceAll('\\', '/'))) {
  const db = getDb();
  const listed = db.select().from(stocks).where(and(eq(stocks.onList, true), eq(stocks.isIndex, false))).all();
  const series = listed
    .map((s) => db.select({ c: dailyBars.adjClose }).from(dailyBars).where(eq(dailyBars.stockId, s.id)).orderBy(asc(dailyBars.date)).all().map((r) => r.c))
    .filter((c) => c.length >= MIN_BARS);
  console.log(`stocks with enough history: ${series.length}/${listed.length}`);
  if (series.length === 0) {
    console.log('No data. Run a refresh first (npm run dev, then POST /api/refresh).');
    process.exitCode = 1;
  } else {
    const a = analyse(series);
    console.log(`observations: ${a.observations}`);
    console.log(`label share:  buy ${pct(a.share.buy)}  hold ${pct(a.share.hold)}  sell ${pct(a.share.sell)}`);
    console.log(`median run:   ${a.medianRun} trading days`);
    console.log(`avg ${FORWARD}-day forward return: buy ${pct(a.avgFwd.buy)}  hold ${pct(a.avgFwd.hold)}  sell ${pct(a.avgFwd.sell)}`);
    console.log(`checks: medianRun>=10 ${a.pass.medianRun ? 'PASS' : 'FAIL'} | no label >70% ${a.pass.maxShare ? 'PASS' : 'FAIL'} | buy>=hold,sell ${a.pass.buyBeatsOthers ? 'PASS' : 'FAIL'}`);
    console.log(a.pass.all ? 'S3 sanity: PASS' : 'S3 sanity: FAIL (do not tune now; record in spikes/RESULTS.md)');
  }
}
