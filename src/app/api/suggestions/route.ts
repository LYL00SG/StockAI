import { StockAiError } from '@/core/errors';
import { createSuggestion } from '@/core/portfolio/suggest';
import { getSuggestion } from '@/core/queries/suggestion';
import type { RiskLevel } from '@/core/types';
import { toMinor } from '@/lib/format';
import { db, handle, parseMarket, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

const RISKS: RiskLevel[] = ['conservative', 'balanced', 'aggressive'];

/** Body: { budget: number (major units, e.g. 1000.50), risk, market }. Exactly the three inputs of PRD story 5. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const market = parseMarket(body.market);
    const risk = body.risk as RiskLevel;
    if (!RISKS.includes(risk)) throw new StockAiError('VALIDATION', 'Risk level must be conservative, balanced or aggressive.');
    if (typeof body.budget !== 'number' || !Number.isFinite(body.budget) || body.budget <= 0) {
      throw new StockAiError('VALIDATION', 'Budget must be a number above 0.');
    }

    const id = createSuggestion(db(), { market, risk, budgetMinor: toMinor(body.budget) });
    return Response.json(getSuggestion(db(), id), { status: 201 });
  });
}
