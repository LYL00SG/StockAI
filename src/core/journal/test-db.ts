// Test helpers only (never imported by app code). One throwaway SQLite file per call, migrated and seeded.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { seed } from '../../../scripts/seed';
import { getDb, type Db } from '../db/client';
import { dailyBars, labelSnapshots, recommendations, stocks } from '../db/schema';
import type { Label } from '../types';

export function makeTestDb(): Db {
  const dir = mkdtempSync(join(tmpdir(), 'stockai-test-'));
  const db = getDb(join(dir, 'test.db'));
  seed(db);
  return db;
}

export function stockIdOf(db: Db, ticker: string): number {
  const row = db.select({ id: stocks.id }).from(stocks).where(eq(stocks.ticker, ticker)).get();
  if (!row) throw new Error(`test setup: no stock ${ticker}`);
  return row.id;
}

/** Flat bars (open = high = low = close = adjClose) from { date: close }. */
export function addBars(db: Db, ticker: string, closes: Record<string, number>): void {
  const stockId = stockIdOf(db, ticker);
  for (const [date, close] of Object.entries(closes)) {
    db.insert(dailyBars).values({ stockId, date, open: close, high: close, low: close, close, adjClose: close, volume: 1 }).run();
  }
}

export function addSnapshot(db: Db, ticker: string, tradeDate: string, label: Label): void {
  db.insert(labelSnapshots)
    .values({ stockId: stockIdOf(db, ticker), tradeDate, label, score: 0, signals: '{}' })
    .run();
}

export function addRec(
  db: Db,
  ticker: string,
  over: Partial<typeof recommendations.$inferInsert> = {},
): number {
  return db
    .insert(recommendations)
    .values({
      source: 'label_flip',
      stockId: stockIdOf(db, ticker),
      action: 'buy',
      priceAtRec: 100,
      recDate: '2026-12-01',
      status: 'pending',
      ...over,
    })
    .returning({ id: recommendations.id })
    .get().id;
}
