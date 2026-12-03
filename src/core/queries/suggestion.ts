import { asc, desc, eq, and } from 'drizzle-orm';
import type { Db } from '../db/client';
import { recommendations, stocks, suggestionLines, suggestions } from '../db/schema';
import { computeSectorWarnings, type SectorWarning } from '../portfolio/build';
import type { FeeRule, Market, RecStatus, RiskLevel } from '../types';

export interface SuggestionLineView {
  id: number;
  stockId: number;
  ticker: string;
  name: string;
  sector: string;
  weightBp: number;
  qtyMicro: number;
  price: number;
  costMinor: number;
  feeMinor: number;
  tracked: boolean;
  /** Set once the line is tracked. */
  recommendationId: number | null;
  recommendationStatus: RecStatus | null;
}

export interface SuggestionView {
  id: number;
  createdAt: string;
  tradeDate: string;
  market: Market;
  budgetMinor: number;
  risk: RiskLevel;
  fee: FeeRule;
  cashMinor: number;
  summary: string;
  lines: SuggestionLineView[];
  sectorWarnings: SectorWarning[];
}

/** The newest saved suggestion for a market (with its lines), or null if there is none. */
export function getLatestSuggestion(db: Db, market: Market): SuggestionView | null {
  const s = db
    .select()
    .from(suggestions)
    .where(eq(suggestions.market, market))
    .orderBy(desc(suggestions.id))
    .limit(1)
    .get();
  return s ? toView(db, s) : null;
}

export function getSuggestion(db: Db, id: number): SuggestionView | null {
  const s = db.select().from(suggestions).where(eq(suggestions.id, id)).get();
  return s ? toView(db, s) : null;
}

function toView(db: Db, s: typeof suggestions.$inferSelect): SuggestionView {
  const lines: SuggestionLineView[] = db
    .select({ line: suggestionLines, stock: stocks })
    .from(suggestionLines)
    .innerJoin(stocks, eq(stocks.id, suggestionLines.stockId))
    .where(eq(suggestionLines.suggestionId, s.id))
    .orderBy(asc(suggestionLines.id))
    .all()
    .map(({ line, stock }) => {
      const rec = db
        .select()
        .from(recommendations)
        .where(and(eq(recommendations.suggestionLineId, line.id)))
        .get();
      return {
        id: line.id,
        stockId: line.stockId,
        ticker: stock.ticker,
        name: stock.name,
        sector: stock.sector,
        weightBp: line.weightBp,
        qtyMicro: line.qtyMicro,
        price: line.price,
        costMinor: line.costMinor,
        feeMinor: line.feeMinor,
        tracked: line.tracked,
        recommendationId: rec?.id ?? null,
        recommendationStatus: (rec?.status as RecStatus | undefined) ?? null,
      };
    });

  return {
    id: s.id,
    createdAt: s.createdAt,
    tradeDate: s.tradeDate,
    market: s.market as Market,
    budgetMinor: s.budgetMinor,
    risk: s.risk as RiskLevel,
    fee: JSON.parse(s.feeRule) as FeeRule,
    cashMinor: s.cashMinor,
    summary: s.summary,
    lines,
    sectorWarnings: computeSectorWarnings(lines.map((l) => ({ sector: l.sector, amountMinor: l.costMinor }))),
  };
}
