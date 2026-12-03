// Builds a suggestion from today's labels and saves it (PRD stories 1, 5, 9).
// Reads labels, prices and settings from the DB; the money maths is the pure buildPortfolio.
// Relative imports only.
//
// Aiyoh, so many steps just to answer "what to buy"... but at least it never over budget, so can sleep.
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dailyBars, labelSnapshots, stocks, suggestionLines, suggestions } from '../db/schema';
import { StockAiError } from '../errors';
import { getFeeRule, getRiskParams } from '../queries/settings';
import { RISK_DEFAULTS, type RiskLevel, type Market } from '../types';
import { MAX_BUDGET_MINOR, buildPortfolio, type Candidate } from './build';

export interface CreateSuggestionInput {
  market: Market;
  /** Minor units (cents or sen). */
  budgetMinor: number;
  risk: RiskLevel;
}

const RISK_NAME: Record<RiskLevel, string> = { conservative: 'Conservative', balanced: 'Balanced', aggressive: 'Aggressive' };

function summarise(risk: RiskLevel, lines: number, cashMinor: number, budgetMinor: number, buyCount: number): string {
  if (lines === 0) {
    return buyCount === 0
      ? `No Buy-labelled stocks today, so everything stays as cash (${RISK_NAME[risk]}).`
      : `None of today's Buy stocks fit the ${RISK_NAME[risk]} rules or this budget, so everything stays as cash.`;
  }
  const cashPct = Math.round((cashMinor / budgetMinor) * 100);
  return `${lines} Buy stock${lines === 1 ? '' : 's'}, ${cashPct}% kept as cash (${RISK_NAME[risk]}).`;
}

/** Candidates for a market: listed stocks with a label and a price. The builder keeps only the Buy ones. */
function loadCandidates(db: Db, market: Market): { candidates: Candidate[]; tradeDate: string | null } {
  const listed = db
    .select()
    .from(stocks)
    .where(and(eq(stocks.market, market), eq(stocks.onList, true), eq(stocks.isIndex, false)))
    .orderBy(asc(stocks.id))
    .all();

  const candidates: Candidate[] = [];
  let tradeDate: string | null = null;
  for (const s of listed) {
    const snap = db.select().from(labelSnapshots).where(eq(labelSnapshots.stockId, s.id)).orderBy(desc(labelSnapshots.tradeDate)).limit(1).get();
    const bar = db.select({ close: dailyBars.close }).from(dailyBars).where(eq(dailyBars.stockId, s.id)).orderBy(desc(dailyBars.date)).limit(1).get();
    if (!snap || !bar || !(bar.close > 0)) continue; // no label or no price: cannot be suggested
    if (!tradeDate || snap.tradeDate > tradeDate) tradeDate = snap.tradeDate;

    let vol = Number.POSITIVE_INFINITY; // unknown volatility is treated as too jumpy for capped levels
    try {
      const v = (JSON.parse(snap.signals) as { values?: { vol60Ann?: unknown } }).values?.vol60Ann;
      if (typeof v === 'number' && Number.isFinite(v)) vol = v;
    } catch {
      /* keep Infinity */
    }
    candidates.push({
      stockId: s.id,
      ticker: s.ticker,
      sector: s.sector,
      price: bar.close,
      vol60Ann: vol,
      label: snap.label as Candidate['label'],
    });
  }
  return { candidates, tradeDate };
}

/** Builds and saves a suggestion. Returns its id. Never exceeds the budget (see buildPortfolio). */
export function createSuggestion(db: Db, input: CreateSuggestionInput, now: Date = new Date()): number {
  const { market, budgetMinor, risk } = input;
  if (market !== 'US' && market !== 'MY') throw new StockAiError('VALIDATION', 'Market must be "US" or "MY".');
  if (!(risk in RISK_DEFAULTS)) throw new StockAiError('VALIDATION', 'Risk level must be conservative, balanced or aggressive.');
  if (!Number.isSafeInteger(budgetMinor) || budgetMinor <= 0) throw new StockAiError('VALIDATION', 'Budget must be more than 0.');
  if (budgetMinor > MAX_BUDGET_MINOR) throw new StockAiError('VALIDATION', 'Budget is too large (the limit is 10,000,000).');

  const { candidates, tradeDate } = loadCandidates(db, market);
  if (!tradeDate) {
    throw new StockAiError('NO_DATA', 'There are no labels yet. Open the dashboard and let it finish updating first.');
  }

  const fee = getFeeRule(db, market);
  const result = buildPortfolio({ budgetMinor, risk: getRiskParams(db, risk), fee, candidates });
  const buyCount = candidates.filter((c) => c.label === 'buy').length;

  return db.transaction((tx) => {
    const row = tx
      .insert(suggestions)
      .values({
        createdAt: now.toISOString(),
        tradeDate,
        market,
        budgetMinor,
        risk,
        feeRule: JSON.stringify(fee),
        cashMinor: result.cashMinor,
        summary: summarise(risk, result.lines.length, result.cashMinor, budgetMinor, buyCount),
      })
      .returning({ id: suggestions.id })
      .get();
    for (const l of result.lines) {
      tx.insert(suggestionLines)
        .values({
          suggestionId: row.id,
          stockId: l.stockId,
          weightBp: l.weightBp,
          qtyMicro: l.qtyMicro,
          price: l.price,
          costMinor: l.costMinor,
          feeMinor: l.feeMinor,
          tracked: false,
        })
        .run();
    }
    return row.id;
  });
}
