// Read model for the journal page and the MCP `get_journal` tool (stories 3 and 7).
// "What if" numbers and the success metrics come from Track A's getMetrics (stubbed until 1A.8 merges).
import { desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { recommendations, stocks, trades } from '../db/schema';
import { getMetrics, type Metrics } from '../metrics/index';
import type { Market, RecStatus } from '../types';

export interface JournalRecommendation {
  id: number;
  ticker: string;
  name: string;
  source: 'suggestion' | 'label_flip';
  action: 'buy' | 'sell';
  priceAtRec: number;
  recDate: string;
  deadlineDate: string | null;
  status: RecStatus;
  tradeId: number | null;
  /** 20-trading-day returns. Null until that day has been reached. */
  whatIf: { ifFollowed: number | null; whatYouDid: number | null };
}

export interface JournalTrade {
  id: number;
  date: string;
  ticker: string;
  name: string;
  side: 'buy' | 'sell';
  qtyMicro: number;
  price: number;
  feeMinor: number;
  source: 'app' | 'mcp';
  recommendationId: number | null;
  /** 20-trading-day return after this trade, or null if not reached yet. */
  outcome: number | null;
}

export interface Journal {
  market: Market;
  recommendations: JournalRecommendation[];
  trades: JournalTrade[];
  metrics: Pick<Metrics, 'followThrough' | 'missedGain' | 'guardrail'>;
}

/** `since` is a YYYY-MM-DD date: only recommendations and trades on or after it are returned. Newest first. */
export function getJournal(db: Db, market: Market, since?: string): Journal {
  const metrics = getMetrics(db, market);

  const recRows = db
    .select({ rec: recommendations, stock: stocks })
    .from(recommendations)
    .innerJoin(stocks, eq(stocks.id, recommendations.stockId))
    .where(eq(stocks.market, market))
    .orderBy(desc(recommendations.recDate), desc(recommendations.id))
    .all()
    .filter(({ rec }) => !since || rec.recDate >= since);

  const tradeRows = db
    .select({ trade: trades, stock: stocks })
    .from(trades)
    .innerJoin(stocks, eq(stocks.id, trades.stockId))
    .where(eq(stocks.market, market))
    .orderBy(desc(trades.date), desc(trades.id))
    .all()
    .filter(({ trade }) => !since || trade.date >= since);

  return {
    market,
    recommendations: recRows.map(({ rec, stock }) => ({
      id: rec.id,
      ticker: stock.ticker,
      name: stock.name,
      source: rec.source as JournalRecommendation['source'],
      action: rec.action as 'buy' | 'sell',
      priceAtRec: rec.priceAtRec,
      recDate: rec.recDate,
      deadlineDate: rec.deadlineDate,
      status: rec.status as RecStatus,
      tradeId: rec.tradeId,
      whatIf: metrics.whatIf[rec.id] ?? { ifFollowed: null, whatYouDid: null },
    })),
    trades: tradeRows.map(({ trade, stock }) => ({
      id: trade.id,
      date: trade.date,
      ticker: stock.ticker,
      name: stock.name,
      side: trade.side as 'buy' | 'sell',
      qtyMicro: trade.qtyMicro,
      price: trade.price,
      feeMinor: trade.feeMinor,
      source: trade.source as 'app' | 'mcp',
      recommendationId: trade.recommendationId,
      outcome: metrics.tradeOutcome[trade.id] ?? null,
    })),
    metrics: { followThrough: metrics.followThrough, missedGain: metrics.missedGain, guardrail: metrics.guardrail },
  };
}
