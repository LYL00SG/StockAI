import { MARKET_META, type Market } from './types';

/** Sorted unique trading dates, derived from an index's bar dates. */
export function tradingDays(indexBarDates: string[]): string[] {
  return [...new Set(indexBarDates)].sort();
}

/** The trading day `n` days after `from`, or null if the calendar doesn't know it yet. `from` need not be a trading day. */
export function addTradingDays(days: string[], from: string, n: number): string | null {
  // index of the first trading day strictly after `from`
  let i = days.findIndex((d) => d > from);
  if (i === -1) return null;
  i += n - 1;
  return i < days.length ? days[i] : null;
}

/** Market-local date (YYYY-MM-DD) and HH:MM for an instant. */
export function localParts(tz: string, now: Date): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/**
 * Last fully completed bar date. Drops a bar dated today (market-local) while the
 * market-local time is before `closeLocal`, so a half-finished session is never used.
 */
export function lastCompletedDate(market: Market, barDates: string[], now: Date): string | null {
  const dates = tradingDays(barDates);
  const meta = MARKET_META[market];
  const local = localParts(meta.tz, now);
  for (let i = dates.length - 1; i >= 0; i--) {
    const d = dates[i];
    if (d > local.date) continue;
    if (d === local.date && local.time < meta.closeLocal) continue;
    return d;
  }
  return null;
}
