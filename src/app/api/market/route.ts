import { cookies } from 'next/headers';
import { MARKET_COOKIE_NAME } from '@/lib/market-cookie';
import { handle, parseMarket, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Remembers the chosen market (US or MY) in a cookie, so every page renders the same market. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const market = parseMarket(body.market);
    const store = await cookies();
    store.set(MARKET_COOKIE_NAME, market, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
    return Response.json({ market });
  });
}
