// recordTrade is THE single write path for trades: the UI and MCP `log_trade` both call it (PRD story 10).
// Relative imports only. No stdout writes (the MCP server uses stdout for the protocol).
//
// Aiyoh, so many rules for one trade... date cannot future, sell cannot more than hold, link cannot before rec.
// Mark Lee only want to write down "I bought 1 share" mah. But okay, okay, do already.
import { and, asc, eq, isNull, lte, or, gte } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client';
import { recommendations, stocks, suggestionLines, suggestions, trades } from '../db/schema';
import { StockAiError } from '../errors';
import { MICRO, type Market, type RecStatus } from '../types';
import { heldQtyMicro } from './holdings';
import { marketLocalDate } from './local-date';

const tradeSchema = z.object({
  ticker: z.string().trim().min(1, 'Ticker is required.'),
  side: z.enum(['buy', 'sell']),
  qtyMicro: z.number().int('Quantity must be a whole number of micro-shares.').positive('Quantity must be more than 0.'),
  price: z.number().positive('Price must be more than 0.').finite(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must look like YYYY-MM-DD.')
    .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'Date is not a real calendar date.'),
  feeMinor: z.number().int('Fee must be a whole number of minor units.').min(0, 'Fee cannot be negative.').default(0),
  recommendationId: z.number().int().positive().nullable().optional(),
  source: z.enum(['app', 'mcp']),
});

export type TradeInput = z.input<typeof tradeSchema>;

export interface RecordTradeResult {
  tradeId: number;
  recommendationId: number | null;
  /** Status of the linked recommendation after this trade, or null if none was linked. */
  status: RecStatus | null;
}

/**
 * Validates and records a trade, then links it to a recommendation.
 *
 * - Rejects: unknown ticker, an index, qty/price <= 0, a date in the future (market-local), a sell larger than the holding.
 * - Link: an explicit `recommendationId`, or else the OLDEST pending recommendation for the same stock where
 *   rec_date <= trade date (never link backwards) and the deadline is unknown (null) or >= trade date.
 * - A linked pending recommendation becomes `followed` (same side) or `against` (opposite side) straight away.
 * - NO de-duplication in v1: recording the same trade twice makes two trades. Documented on purpose.
 *
 * `now` is only for tests.
 */
export function recordTrade(db: Db, rawInput: TradeInput, now: Date = new Date()): RecordTradeResult {
  const parsed = tradeSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new StockAiError('VALIDATION', parsed.error.issues.map((i) => i.message).join(' '));
  }
  const input = parsed.data;

  return db.transaction((tx) => {
    const stock = tx.select().from(stocks).where(eq(stocks.ticker, input.ticker)).get();
    if (!stock) throw new StockAiError('UNKNOWN_TICKER', `Unknown ticker "${input.ticker}".`);
    if (stock.isIndex) throw new StockAiError('VALIDATION', `${input.ticker} is an index and cannot be traded.`);

    const today = marketLocalDate(stock.market as Market, now);
    if (input.date > today) throw new StockAiError('VALIDATION', `Trade date ${input.date} is in the future (today is ${today}).`);

    if (input.side === 'sell') {
      const held = heldQtyMicro(tx, stock.id);
      if (input.qtyMicro > held) {
        throw new StockAiError(
          'VALIDATION',
          `Cannot sell ${input.qtyMicro / 1e6} of ${input.ticker}: you only hold ${held / 1e6}.`,
        );
      }
    }

    // Find the recommendation to link.
    let rec: typeof recommendations.$inferSelect | undefined;
    if (input.recommendationId != null) {
      rec = tx.select().from(recommendations).where(eq(recommendations.id, input.recommendationId)).get();
      if (!rec) throw new StockAiError('VALIDATION', `Recommendation ${input.recommendationId} does not exist.`);
      if (rec.stockId !== stock.id) throw new StockAiError('VALIDATION', `Recommendation ${rec.id} is for a different stock.`);
      if (rec.recDate > input.date) {
        throw new StockAiError('VALIDATION', `Trade dated ${input.date} is before the recommendation (${rec.recDate}).`);
      }
    } else {
      rec = tx
        .select()
        .from(recommendations)
        .where(
          and(
            eq(recommendations.stockId, stock.id),
            eq(recommendations.status, 'pending'),
            lte(recommendations.recDate, input.date),
            or(isNull(recommendations.deadlineDate), gte(recommendations.deadlineDate, input.date)),
          ),
        )
        .orderBy(asc(recommendations.recDate), asc(recommendations.id))
        .limit(1)
        .get();
    }

    const trade = tx
      .insert(trades)
      .values({
        date: input.date,
        stockId: stock.id,
        side: input.side,
        qtyMicro: input.qtyMicro,
        price: input.price,
        feeMinor: input.feeMinor,
        recommendationId: rec?.id ?? null,
        source: input.source,
        createdAt: now.toISOString(),
      })
      .returning({ id: trades.id })
      .get();

    let status: RecStatus | null = null;
    if (rec) {
      status = rec.status as RecStatus;
      const inWindow = rec.deadlineDate === null || input.date <= rec.deadlineDate;
      // Only a still-pending recommendation changes status; finished ones (ignored etc.) stay as they are.
      if (rec.status === 'pending' && inWindow) {
        status = input.side === rec.action ? 'followed' : 'against';
        tx.update(recommendations).set({ status, tradeId: trade.id }).where(eq(recommendations.id, rec.id)).run();
      } else if (rec.tradeId === null) {
        tx.update(recommendations).set({ tradeId: trade.id }).where(eq(recommendations.id, rec.id)).run();
      }
    }

    return { tradeId: trade.id, recommendationId: rec?.id ?? null, status };
  });
}

/** Human units in, as typed in the UI or sent by MCP `log_trade`: shares, price and fee in major units. */
export interface LogTradeInput {
  ticker: string;
  side: 'buy' | 'sell';
  /** Shares, fractions allowed, up to 6 decimal places. */
  quantity: number;
  /** Price per share, major units. */
  price: number;
  /** YYYY-MM-DD. Defaults to today in the stock's own market. */
  date?: string;
  /** Fee for the whole trade, major units. Defaults to 0. */
  fee?: number;
  recommendationId?: number | null;
  source: 'app' | 'mcp';
}

/**
 * The friendly front door to recordTrade, shared by the journal form and MCP `log_trade` (PRD story 10):
 * converts shares to micro-shares and the fee to minor units, fills in today's date, then calls recordTrade,
 * so both entry points create identical rows.
 */
export function logTrade(db: Db, input: LogTradeInput, now: Date = new Date()): RecordTradeResult {
  const { quantity, fee = 0 } = input;
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    throw new StockAiError('VALIDATION', 'Quantity must be more than 0.');
  }
  const qtyMicro = Math.round(quantity * MICRO);
  if (Math.abs(quantity * MICRO - qtyMicro) > 1e-3) {
    throw new StockAiError('VALIDATION', 'Quantity can have at most 6 decimal places.');
  }
  if (typeof fee !== 'number' || !Number.isFinite(fee) || fee < 0) {
    throw new StockAiError('VALIDATION', 'Fee cannot be negative.');
  }

  let date = input.date;
  if (!date) {
    const stock = db.select().from(stocks).where(eq(stocks.ticker, String(input.ticker).trim())).get();
    if (!stock) throw new StockAiError('UNKNOWN_TICKER', `Unknown ticker "${input.ticker}".`);
    date = marketLocalDate(stock.market as Market, now);
  }

  return recordTrade(
    db,
    {
      ticker: input.ticker,
      side: input.side,
      qtyMicro,
      price: input.price,
      date,
      feeMinor: Math.round(fee * 100),
      recommendationId: input.recommendationId ?? null,
      source: input.source,
    },
    now,
  );
}

/**
 * "Track" a suggested portfolio line: marks it tracked and creates a recommendation (source 'suggestion', action 'buy').
 * Safe to call twice: the second call returns the same recommendation.
 */
export function trackSuggestionLine(db: Db, lineId: number): { recommendationId: number } {
  return db.transaction((tx) => {
    const line = tx.select().from(suggestionLines).where(eq(suggestionLines.id, lineId)).get();
    if (!line) throw new StockAiError('NOT_FOUND', `Suggestion line ${lineId} does not exist.`);

    const existing = tx.select().from(recommendations).where(eq(recommendations.suggestionLineId, lineId)).get();
    if (existing) return { recommendationId: existing.id };

    const suggestion = tx.select().from(suggestions).where(eq(suggestions.id, line.suggestionId)).get();
    if (!suggestion) throw new StockAiError('NOT_FOUND', `Suggestion ${line.suggestionId} does not exist.`);

    tx.update(suggestionLines).set({ tracked: true }).where(eq(suggestionLines.id, lineId)).run();
    const rec = tx
      .insert(recommendations)
      .values({
        source: 'suggestion',
        suggestionLineId: lineId,
        stockId: line.stockId,
        action: 'buy',
        priceAtRec: line.price,
        recDate: suggestion.tradeDate,
        deadlineDate: null, // filled by updateRecommendationStatuses once the calendar knows it
        status: 'pending',
        tradeId: null,
      })
      .returning({ id: recommendations.id })
      .get();
    return { recommendationId: rec.id };
  });
}
