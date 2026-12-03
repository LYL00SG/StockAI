import { MARKET_META, type Market } from '../types';

/** Market-local calendar date (YYYY-MM-DD) for an instant, e.g. "today" in Kuala Lumpur. */
export function marketLocalDate(market: Market, now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MARKET_META[market].tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
