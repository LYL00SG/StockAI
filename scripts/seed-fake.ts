// FAKE data for Track B development (1B.1). Writes ONLY to a throwaway database.
//   STOCKAI_DB_PATH=data/fake.db npx tsx scripts/seed-fake.ts
//
// Real fixtures: AAPL, MSFT, 1155.KL, 5347.KL, ^GSPC, ^KLSE (fixtures/yahoo/*-raw.json).
// Every other stock is FAKE: the AAPL (US) or 1155.KL (MY) series scaled and wobbled.
// Labels, reasons and trades are FAKE too. Do not trust any number from this database.
//
// Aiyoh, why I must pretend to be stock market, I only know how to make kopi... but okay lah, can.
import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { getDb, type Db } from '../src/core/db/client';
import {
  dailyBars,
  labelSnapshots,
  reasonCache,
  settings,
  stocks,
  trades,
} from '../src/core/db/schema';
import { MARKET_META, MICRO, type Bar, type Label, type Market } from '../src/core/types';
import { seed } from './seed';

const FIXTURE_DIR = join(process.cwd(), 'fixtures', 'yahoo');
const BASE_SYMBOL: Record<Market, string> = { US: 'AAPL', MY: '1155.KL' };
const REAL_SYMBOLS = ['AAPL', 'MSFT', '1155.KL', '5347.KL', '^GSPC', '^KLSE'];
const LABELS: Label[] = ['buy', 'hold', 'sell'];

// Forced label flips on stocks the fake trades below make "held", so the banner can show held-first.
const FORCED: Record<string, { prev: Label; latest: Label }> = {
  AAPL: { prev: 'hold', latest: 'sell' },
  '1155.KL': { prev: 'hold', latest: 'buy' },
};

/** Never ever touch the real DB, confirm plus chop. */
function guardPath(): string {
  const path = resolve(process.env.STOCKAI_DB_PATH ?? join('data', 'fake.db'));
  const name = basename(path);
  if (name === 'stockai.db' || !/fake/i.test(name)) {
    console.error(
      `[stockai:seed-fake] Refusing to write to "${path}". Use a path whose file name contains "fake", e.g. data/fake.db.`,
    );
    process.exit(1);
  }
  process.env.STOCKAI_DB_PATH = path;
  return path;
}

const fileSafe = (s: string) => s.replace(/\^/g, '_');

function loadFixture(symbol: string): Bar[] {
  const file = join(FIXTURE_DIR, `${fileSafe(symbol)}-raw.json`);
  const json = JSON.parse(readFileSync(file, 'utf8')) as { prices: Record<string, number | string>[] };
  return json.prices.map((p) => ({
    date: String(p.Date),
    open: Number(p.Open),
    high: Number(p.High),
    low: Number(p.Low),
    close: Number(p.Close),
    adjClose: Number(p['Adj Close']),
    volume: Number(p.Volume),
  }));
}

/** Small deterministic PRNG so the fake DB looks the same every run. */
function mulberry32(seedNum: number): () => number {
  let a = seedNum >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** FAKE series: scale + slow wobble of the base series. Wobble differs per ticker so sparklines differ. */
function fakeBars(ticker: string, base: Bar[]): Bar[] {
  const rnd = mulberry32(hash(ticker));
  const scale = 0.3 + rnd() * 2.2;
  const phase = rnd() * Math.PI * 2;
  const amp = 0.05 + rnd() * 0.1;
  const period = 25 + rnd() * 40;
  return base.map((b, i) => {
    const k = scale * (1 + amp * Math.sin(i / period + phase));
    return {
      date: b.date,
      open: b.open * k,
      high: b.high * k,
      low: b.low * k,
      close: b.close * k,
      adjClose: b.adjClose * k,
      volume: Math.round(b.volume * (0.3 + rnd())),
    };
  });
}

function mean(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

/** Plain-number FAKE signals, just so the JSON has the right shape and sane values. */
function fakeSignals(adj: number[], label: Label) {
  const n = adj.length;
  const sma = (len: number) => mean(adj.slice(Math.max(0, n - len)));
  const rets = adj.slice(-61).map((v, i, a) => (i === 0 ? 0 : Math.log(v / a[i - 1]))).slice(1);
  const m = mean(rets);
  const sd = Math.sqrt(mean(rets.map((r) => (r - m) ** 2)));
  const trend = label === 'buy' ? 2 : label === 'sell' ? -2 : 0;
  const momentum = label === 'buy' ? 1 : label === 'sell' ? -1 : 0;
  return {
    score: trend + momentum,
    signals: {
      trend,
      momentum,
      rsi: 0,
      volatility: 0,
      values: {
        close: adj[n - 1],
        sma50: sma(50),
        sma200: sma(200),
        ret63: adj[n - 1] / adj[Math.max(0, n - 64)] - 1,
        rsi14: label === 'buy' ? 62 : label === 'sell' ? 38 : 50,
        vol60Ann: sd * Math.sqrt(252),
      },
    },
  };
}

function fakeReason(name: string, label: Label): string {
  const text: Record<Label, string> = {
    buy: `FAKE: ${name} has been trending up. Looks like a buy.`,
    hold: `FAKE: ${name} is moving sideways. Nothing to do now, just hold.`,
    sell: `FAKE: ${name} has been sliding. Better to avoid it or exit.`,
  };
  return text[label];
}

function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

export function seedFake(db: Db): void {
  seed(db); // real seed data first (stocks, indexes, default fee settings)

  const rows = db.select().from(stocks).all();
  const idOf = new Map(rows.map((r) => [r.ticker, r.id]));

  // 1. Bars: real for the six fixture symbols, fake for the rest.
  const real = new Map(REAL_SYMBOLS.map((s) => [s, loadFixture(s)]));
  const barsByTicker = new Map<string, Bar[]>();
  for (const r of rows) {
    const existing = real.get(r.ticker);
    if (existing) {
      barsByTicker.set(r.ticker, existing);
    } else {
      barsByTicker.set(r.ticker, fakeBars(r.ticker, real.get(BASE_SYMBOL[r.market as Market])!));
    }
  }

  db.transaction((tx) => {
    // Idempotent: this is a throwaway DB, so wipe the tables we fill and fill again.
    tx.delete(dailyBars).run();
    tx.delete(labelSnapshots).run();
    tx.delete(reasonCache).run();
    tx.delete(trades).run();

    for (const [ticker, bars] of barsByTicker) {
      const stockId = idOf.get(ticker)!;
      for (const part of chunk(bars, 500)) {
        tx.insert(dailyBars)
          .values(part.map((b) => ({ stockId, ...b })))
          .run();
      }
    }

    // 2. Label snapshots + template-style reasons for the last 2 trade dates of each market.
    for (const market of ['US', 'MY'] as const) {
      const indexBars = barsByTicker.get(MARKET_META[market].index)!;
      const [prevDate, latestDate] = indexBars.slice(-2).map((b) => b.date);
      const listed = rows.filter((r) => r.market === market && r.onList && !r.isIndex);

      listed.forEach((stock, i) => {
        const forced = FORCED[stock.ticker];
        const latest: Label = forced?.latest ?? LABELS[(i * 7 + (market === 'US' ? 0 : 1)) % 3];
        // Every 5th stock flips between the 2 dates, so the banner has something to show.
        const prev: Label = forced?.prev ?? (i % 5 === 0 ? LABELS[(LABELS.indexOf(latest) + 1) % 3] : latest);
        const adj = barsByTicker.get(stock.ticker)!.map((b) => b.adjClose);

        for (const [tradeDate, label] of [[prevDate, prev], [latestDate, latest]] as const) {
          const s = fakeSignals(adj, label);
          tx.insert(labelSnapshots)
            .values({
              stockId: stock.id,
              tradeDate,
              label,
              score: s.score,
              signals: JSON.stringify(s.signals),
            })
            .run();
        }
        tx.insert(reasonCache)
          .values({ stockId: stock.id, tradeDate: latestDate, text: fakeReason(stock.name, latest), source: 'template' })
          .run();
      });

      // lastVisit = the previous trade date, so the first dashboard open shows the flips.
      tx.insert(settings)
        .values({ key: `lastVisit:${market}`, value: JSON.stringify(`${prevDate}T12:00:00.000Z`) })
        .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(`${prevDate}T12:00:00.000Z`) } })
        .run();
    }

    // 3. A few FAKE trades so holdings, the header and held-first ordering have something to chew on.
    const fakeTrades = [
      { ticker: 'AAPL', qty: 2.5, daysAgo: 30 },
      { ticker: 'MSFT', qty: 1, daysAgo: 20 },
      { ticker: '1155.KL', qty: 150.5, daysAgo: 25 },
    ];
    for (const t of fakeTrades) {
      const bars = barsByTicker.get(t.ticker)!;
      const bar = bars[bars.length - 1 - t.daysAgo];
      tx.insert(trades)
        .values({
          date: bar.date,
          stockId: idOf.get(t.ticker)!,
          side: 'buy',
          qtyMicro: Math.floor(t.qty * MICRO),
          price: bar.close,
          feeMinor: 0,
          recommendationId: null,
          source: 'app',
          createdAt: `${bar.date}T12:00:00.000Z`,
        })
        .run();
    }
  });
}

// Run only when executed directly, not when imported by a test.
if (process.argv[1] && /seed-fake\.ts$/.test(process.argv[1].replaceAll('\\', '/'))) {
  const path = guardPath();
  const db = getDb(path);
  seedFake(db);
  const counts = {
    stocks: db.select().from(stocks).all().length,
    bars: db.select().from(dailyBars).all().length,
    snapshots: db.select().from(labelSnapshots).all().length,
    reasons: db.select().from(reasonCache).all().length,
    trades: db.select().from(trades).all().length,
  };
  // sanity: show the flips we planted
  const flips = db
    .select({ id: stocks.id, ticker: stocks.ticker })
    .from(stocks)
    .where(and(eq(stocks.onList, true), eq(stocks.isIndex, false)))
    .all()
    .filter((s) => {
      const snaps = db.select().from(labelSnapshots).where(eq(labelSnapshots.stockId, s.id)).all();
      return snaps.length === 2 && snaps[0].label !== snaps[1].label;
    }).length;
  console.error(`[stockai:seed-fake] wrote FAKE data to ${path}`, { ...counts, flips });
}
