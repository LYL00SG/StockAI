import { StockAiError } from '@/core/errors';
import { trackSuggestionLine } from '@/core/journal/trades-repo';
import { db, handle } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** "Track" a suggested line: it becomes a recommendation the journal follows (PRD story 3). */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const lineId = Number(id);
    if (!Number.isInteger(lineId) || lineId <= 0) throw new StockAiError('VALIDATION', 'Invalid line id.');
    return Response.json(trackSuggestionLine(db(), lineId), { status: 201 });
  });
}
