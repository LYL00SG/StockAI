import { and, asc, eq, inArray, lte, desc } from 'drizzle-orm';
import { tradingDays } from '../calendar';
import type { Db } from '../db/client';
import { dailyBars, recommendations, stocks, trades } from '../db/schema';
import { MARKET_META, type Market } from '../types';
import type { MetricsInput, RecInput, TradeInput } from './compute';

/** Loads everything computeMetrics needs for one market. */
export function loadMetricsInput(db: Db, market: Market): MetricsInput {
  const marketStocks = db.select().from(stocks).where(eq(stocks.market, market)).all();
  const ids = marketStocks.map((s) => s.id);
  const index = marketStocks.find((s) => s.ticker === MARKET_META[market].index);

  const recs: RecInput[] = ids.length
    ? db.select().from(recommendations).where(inArray(recommendations.stockId, ids)).all().map((r) => ({
        id: r.id,
        stockId: r.stockId,
        action: r.action as RecInput['action'],
        priceAtRec: r.priceAtRec,
        recDate: r.recDate,
        status: r.status as RecInput['status'],
        tradeId: r.tradeId,
      }))
    : [];
  const tradeRows: TradeInput[] = ids.length
    ? db.select().from(trades).where(inArray(trades.stockId, ids)).all().map((t) => ({
        id: t.id,
        stockId: t.stockId,
        side: t.side as TradeInput['side'],
        date: t.date,
        price: t.price,
      }))
    : [];

  const days = index
    ? tradingDays(db.select({ d: dailyBars.date }).from(dailyBars).where(eq(dailyBars.stockId, index.id)).orderBy(asc(dailyBars.date)).all().map((r) => r.d))
    : [];

  // Raw closes for the stocks involved, loaded once.
  const involved = [...new Set([...recs.map((r) => r.stockId), ...tradeRows.map((t) => t.stockId)])];
  const closes = new Map<string, number>();
  if (involved.length) {
    for (const b of db.select({ s: dailyBars.stockId, d: dailyBars.date, c: dailyBars.close }).from(dailyBars).where(inArray(dailyBars.stockId, involved)).all())
      closes.set(`${b.s}|${b.d}`, b.c);
  }

  return {
    recs,
    trades: tradeRows,
    days,
    closeOf: (stockId, date) => closes.get(`${stockId}|${date}`) ?? null,
    indexCloseOnOrBefore: (date) => {
      if (!index) return null;
      const row = db
        .select({ c: dailyBars.close })
        .from(dailyBars)
        .where(and(eq(dailyBars.stockId, index.id), lte(dailyBars.date, date)))
        .orderBy(desc(dailyBars.date))
        .get();
      return row?.c ?? null;
    },
  };
}
