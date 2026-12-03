import 'server-only';
import { getDb } from '@/core/db/client';
import { createYahooMarketData } from '@/core/market/yahoo-mcp';
import { getReasonWriter } from '@/core/reasons';
import { getRefreshStatus, startRefresh } from '@/core/refresh/run-refresh';

export const dynamic = 'force-dynamic';

/** Current refresh status. */
export async function GET() {
  return Response.json(getRefreshStatus());
}

/** Starts a refresh (single flight) and returns immediately; poll GET for progress. */
export async function POST() {
  const status = startRefresh(getDb(), {
    marketData: createYahooMarketData,
    reasons: await getReasonWriter(),
    now: new Date(),
  });
  return Response.json(status, { status: 202 });
}
