import { markVisited } from '@/core/queries/visit';
import { db, handle, parseMarket, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Marks the market as visited. Called by the RefreshBar only after the refreshed page has rendered. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    markVisited(db(), parseMarket(body.market));
    return Response.json({ ok: true });
  });
}
