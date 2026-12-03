import { localParts } from '../calendar';
import { MARKET_META, type Market } from '../types';

const isWeekend = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};

const prevDay = (date: string) => new Date(new Date(`${date}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);

/**
 * Market-local "YYYY-MM-DD HH:MM" of the most recent session close at or before `now`
 * (latest weekday whose closeLocal has passed). Holidays are not known here: a holiday
 * only causes one harmless extra fetch.
 */
export function sessionCloseKey(market: Market, now: Date): string {
  const { tz, closeLocal } = MARKET_META[market];
  const local = localParts(tz, now);
  let date = local.date;
  if (isWeekend(date) || local.time < closeLocal) {
    date = prevDay(date);
    while (isWeekend(date)) date = prevDay(date);
  }
  return `${date} ${closeLocal}`;
}

/** True when prices were already fetched after the market's most recent close. */
export function isFetchGated(market: Market, lastFetchAt: string | null, now: Date): boolean {
  if (!lastFetchAt) return false;
  const t = new Date(lastFetchAt);
  if (Number.isNaN(t.getTime())) return false;
  const l = localParts(MARKET_META[market].tz, t);
  return `${l.date} ${l.time}` >= sessionCloseKey(market, now);
}
