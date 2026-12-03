import { and, asc, eq, lte } from 'drizzle-orm';
import { clientOf, type Db } from '../db/client';
import { dailyBars, settings } from '../db/schema';
import type { Bar } from '../types';

/** Upsert by (stock, date). Re-fetching rewrites adjClose, which Yahoo revises after dividends/splits. */
export function upsertBars(db: Db, stockId: number, bars: Bar[]): void {
  if (bars.length === 0) return;
  // One prepared statement in one transaction: ~70k rows on the first 5y fetch is too slow row-by-row via the query builder.
  const sqlite = clientOf(db);
  const stmt = sqlite.prepare(
    `INSERT INTO daily_bars (stock_id, date, open, high, low, close, adj_close, volume)
     VALUES (@stockId, @date, @open, @high, @low, @close, @adjClose, @volume)
     ON CONFLICT (stock_id, date) DO UPDATE SET
       open = excluded.open, high = excluded.high, low = excluded.low,
       close = excluded.close, adj_close = excluded.adj_close, volume = excluded.volume`,
  );
  sqlite.transaction((rows: Bar[]) => {
    for (const b of rows) stmt.run({ stockId, ...b });
  })(bars);
}

export function barDates(db: Db, stockId: number): string[] {
  return db
    .select({ date: dailyBars.date })
    .from(dailyBars)
    .where(eq(dailyBars.stockId, stockId))
    .orderBy(asc(dailyBars.date))
    .all()
    .map((r) => r.date);
}

export function lastBarDate(db: Db, stockId: number): string | null {
  const d = barDates(db, stockId);
  return d.length ? d[d.length - 1] : null;
}

/** Chronological adjusted closes up to and including `date`. */
export function adjClosesUpTo(db: Db, stockId: number, date: string): number[] {
  return db
    .select({ adjClose: dailyBars.adjClose })
    .from(dailyBars)
    .where(and(eq(dailyBars.stockId, stockId), lte(dailyBars.date, date)))
    .orderBy(asc(dailyBars.date))
    .all()
    .map((r) => r.adjClose);
}

export function getSetting(db: Db, key: string): string | null {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  return row ? (JSON.parse(row.value) as string) : null;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.insert(settings)
    .values({ key, value: JSON.stringify(value) })
    .onConflictDoUpdate({ target: settings.key, set: { value: JSON.stringify(value) } })
    .run();
}
