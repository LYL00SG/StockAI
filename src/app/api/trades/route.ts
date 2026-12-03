import { StockAiError } from '@/core/errors';
import { logTrade } from '@/core/journal/trades-repo';
import { db, handle, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * Records a trade you made at your broker. Body: { ticker, side, quantity, price, date?, fee?, recommendationId? }
 * in everyday units (shares, price and fee in major units). Uses the same function as MCP `log_trade`.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    if (typeof b.ticker !== 'string') throw new StockAiError('VALIDATION', 'Pick a stock.');
    if (b.side !== 'buy' && b.side !== 'sell') throw new StockAiError('VALIDATION', 'Side must be buy or sell.');
    if (typeof b.quantity !== 'number') throw new StockAiError('VALIDATION', 'Quantity must be a number.');
    if (typeof b.price !== 'number') throw new StockAiError('VALIDATION', 'Price must be a number.');
    if (b.date !== undefined && typeof b.date !== 'string') throw new StockAiError('VALIDATION', 'Date must look like YYYY-MM-DD.');
    if (b.fee !== undefined && typeof b.fee !== 'number') throw new StockAiError('VALIDATION', 'Fee must be a number.');
    if (b.recommendationId != null && typeof b.recommendationId !== 'number') {
      throw new StockAiError('VALIDATION', 'Recommendation must be a number.');
    }

    const result = logTrade(db(), {
      ticker: b.ticker,
      side: b.side,
      quantity: b.quantity,
      price: b.price,
      date: b.date || undefined,
      fee: b.fee,
      recommendationId: (b.recommendationId as number | null | undefined) ?? null,
      source: 'app',
    });
    return Response.json(result, { status: 201 });
  });
}
