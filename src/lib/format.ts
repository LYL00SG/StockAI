// Display helpers shared by server and client components. No server-only imports here.
import { MARKET_META, MICRO, type Market } from '@/core/types';

export function formatMoney(minor: number, market: Market): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: MARKET_META[market].currency }).format(minor / 100);
}

/** A price in major units (not minor). */
export function formatPrice(price: number | null, market: Market): string {
  if (price === null) return '–';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: MARKET_META[market].currency, maximumFractionDigits: 2 }).format(price);
}

/** 0.0123 -> "+1.2%". Null -> en dash. */
export function formatPct(x: number | null, digits = 1): string {
  if (x === null || Number.isNaN(x)) return '–';
  const s = (x * 100).toFixed(digits);
  return `${x > 0 ? '+' : ''}${s}%`;
}

/** Micro-shares -> shares with 6 decimals, as the PRD asks for fractional quantities. */
export function formatQty(micro: number): string {
  return (micro / MICRO).toFixed(6);
}

/** "2026-12-02" -> "2 Dec 2026". */
export function formatDate(d: string | null): string {
  if (!d) return '–';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Basis points -> "25%". */
export function formatBp(bp: number): string {
  return `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 1)}%`;
}

/** Major units typed by the user -> integer minor units (rounded to avoid 0.1+0.2 style float drift). */
export function toMinor(major: number): number {
  return Math.round(major * 100);
}
