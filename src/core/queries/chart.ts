import { desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dailyBars, stocks } from '../db/schema';
import { StockAiError } from '../errors';

export const CHART_RANGES = { '1M': 21, '3M': 63, '1Y': 252 } as const;
export type ChartRange = keyof typeof CHART_RANGES;

export interface ChartData {
  ticker: string;
  range: ChartRange;
  /** Raw closes, oldest first. */
  points: { date: string; close: number }[];
}

/** Price history for the 1M / 3M / 1Y chart. Ranges are counted in trading days (21 / 63 / 252 bars). */
export function getChart(db: Db, ticker: string, range: ChartRange): ChartData {
  if (!(range in CHART_RANGES)) {
    throw new StockAiError('VALIDATION', `Range must be one of ${Object.keys(CHART_RANGES).join(', ')}.`);
  }
  const stock = db.select().from(stocks).where(eq(stocks.ticker, ticker)).get();
  if (!stock) throw new StockAiError('UNKNOWN_TICKER', `Unknown ticker "${ticker}".`);

  const rows = db
    .select({ date: dailyBars.date, close: dailyBars.close })
    .from(dailyBars)
    .where(eq(dailyBars.stockId, stock.id))
    .orderBy(desc(dailyBars.date))
    .limit(CHART_RANGES[range])
    .all();
  return { ticker, range, points: rows.reverse() };
}
