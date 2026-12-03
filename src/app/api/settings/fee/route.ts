import { StockAiError } from '@/core/errors';
import { setFeeRule } from '@/core/queries/settings';
import { db, handle, parseMarket, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * Saves the fee rule of one market. Body: { market, kind: 'pct' | 'flat', value }.
 * `value` is in everyday units: a percentage like 0.25 (meaning 0.25%), or an amount like 1.50 per trade.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    const market = parseMarket(b.market);
    if (typeof b.value !== 'number' || !Number.isFinite(b.value) || b.value < 0) {
      throw new StockAiError('VALIDATION', 'Fee must be a number, 0 or more.');
    }
    const rule =
      b.kind === 'pct'
        ? { kind: 'pct', bp: Math.round(b.value * 100) } // 0.25% -> 25 basis points
        : b.kind === 'flat'
          ? { kind: 'flat', minor: Math.round(b.value * 100) } // 1.50 -> 150 minor units
          : null;
    if (!rule) throw new StockAiError('VALIDATION', 'Fee type must be a percentage or a flat amount.');
    return Response.json(setFeeRule(db(), market, rule));
  });
}
