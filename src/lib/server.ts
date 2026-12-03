// Server-only helpers for pages and route handlers (never imported by client components).
import 'server-only';
import { cookies } from 'next/headers';
import { getDb } from '@/core/db/client';
import { StockAiError } from '@/core/errors';
import type { Market } from '@/core/types';

import { MARKET_COOKIE_NAME } from './market-cookie';

export function db() {
  return getDb();
}

/** Current market from the cookie, defaulting to US. */
export async function getMarket(): Promise<Market> {
  const store = await cookies();
  return store.get(MARKET_COOKIE_NAME)?.value === 'MY' ? 'MY' : 'US';
}

export function parseMarket(v: unknown): Market {
  if (v === 'US' || v === 'MY') return v;
  throw new StockAiError('VALIDATION', 'Market must be "US" or "MY".');
}

const UPSTREAM = new Set(['MARKET_DATA', 'AI_UPSTREAM']);

/**
 * Wraps a route handler: StockAiError becomes `{error:{code,message}}` with 400 (or 502 for upstream failures).
 * Anything else is logged to stderr and returned as a generic 500, never a stack trace (plan "Errors").
 */
export async function handle(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof StockAiError) {
      return Response.json({ error: { code: e.code, message: e.message } }, { status: UPSTREAM.has(e.code) ? 502 : 400 });
    }
    console.error('[stockai:api]', e);
    return Response.json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } }, { status: 500 });
  }
}

/** Reads a JSON body, or throws a VALIDATION error instead of a raw parse error. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await req.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new StockAiError('VALIDATION', 'Request body must be a JSON object.');
}
