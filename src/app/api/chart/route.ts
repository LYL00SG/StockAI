import { CHART_RANGES, getChart, type ChartRange } from '@/core/queries/chart';
import { StockAiError } from '@/core/errors';
import { db, handle } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(() => {
    const url = new URL(req.url);
    const ticker = url.searchParams.get('ticker');
    const range = url.searchParams.get('range') ?? '3M';
    if (!ticker) throw new StockAiError('VALIDATION', 'ticker is required.');
    if (!(range in CHART_RANGES)) throw new StockAiError('VALIDATION', 'range must be 1M, 3M or 1Y.');
    return Response.json(getChart(db(), ticker, range as ChartRange));
  });
}
