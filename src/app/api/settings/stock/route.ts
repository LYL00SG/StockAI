import { StockAiError } from '@/core/errors';
import { setStockOnList } from '@/core/queries/settings';
import { db, handle, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Puts a seeded stock on or off the short list. Body: { ticker, onList }. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    if (typeof b.ticker !== 'string' || typeof b.onList !== 'boolean') {
      throw new StockAiError('VALIDATION', 'Body must be { ticker: string, onList: boolean }.');
    }
    setStockOnList(db(), b.ticker, b.onList);
    return Response.json({ ticker: b.ticker, onList: b.onList });
  });
}
