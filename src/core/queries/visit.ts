// Last-visit bookkeeping for the since-last-visit banner (PRD story 8). Settings key: lastVisit:<market>.
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { settings } from '../db/schema';
import type { Market } from '../types';

/** ISO timestamp of the last visit, or null if this market has never been opened. */
export function getLastVisit(db: Db, market: Market): string | null {
  const row = db.select().from(settings).where(eq(settings.key, `lastVisit:${market}`)).get();
  if (!row) return null;
  try {
    const v: unknown = JSON.parse(row.value);
    return typeof v === 'string' ? v : null;
  } catch {
    return null; // a corrupt value must not break the dashboard
  }
}

/**
 * Records "you have seen the app now". Call it only AFTER the refresh finished and the banner showed the new
 * snapshots. If it ran on first render, that day's label changes would never be shown (plan 1B.6, story 8).
 */
export function markVisited(db: Db, market: Market, now: Date = new Date()): void {
  const value = JSON.stringify(now.toISOString());
  db.insert(settings)
    .values({ key: `lastVisit:${market}`, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}
