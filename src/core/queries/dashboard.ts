// Read model for the dashboard (stories 2, 4, 8) and the MCP `list_stocks` tool.
// Read-only: never calls Yahoo or the AI. Relative imports only.
import { and, asc, desc, eq, lte } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dailyBars, labelSnapshots, reasonCache, stocks } from '../db/schema';
import { getHoldings, heldStockIds, type HoldingsSummary } from '../journal/holdings';
import { marketLocalDate } from '../journal/local-date';
import type { SignalBreakdown, Label, Market } from '../types';
import { MARKET_META } from '../types';
import { templateReason } from '../reasons/template';
import { getLastVisit } from './visit';

export const SPARKLINE_BARS = 63;
const NOT_ENOUGH_HISTORY = 'Not enough history yet to give a label.';

export interface StockRow {
  stockId: number;
  ticker: string;
  name: string;
  sector: string;
  held: boolean;
  /** Latest raw close, or null when we have no bars. */
  price: number | null;
  /** Latest raw close vs the one before, as a fraction (0.01 = +1%). */
  changePct: number | null;
  /** Up to 63 raw closes, oldest first. */
  sparkline: number[];
  /** Null when there is not enough history for a label (AC2: shown as "not enough history"). */
  label: Label | null;
  /** Trade date the label belongs to. */
  labelDate: string | null;
  score: number | null;
  /** The numbers behind the label (trend, momentum, RSI, volatility), when the snapshot has them. */
  signals: SignalBreakdown | null;
  reason: { text: string; source: 'ai' | 'template' };
}

export interface LabelChange {
  stockId: number;
  ticker: string;
  name: string;
  from: Label;
  to: Label;
  held: boolean;
  fromDate: string;
  toDate: string;
}

export interface Dashboard {
  market: Market;
  stocks: StockRow[];
  holdings: HoldingsSummary;
  /** Changes since the last visit. Held stocks first. */
  labelChangesSinceLastVisit: LabelChange[];
  /** True when this market has never been visited (no banner is shown then). */
  firstVisit: boolean;
  lastVisit: string | null;
  dataAsOf: { prices: string | null; labels: string | null };
}

function parseSignals(json: string): SignalBreakdown | null {
  try {
    const s = JSON.parse(json) as SignalBreakdown;
    return s && typeof s === 'object' && s.values ? s : null; // seed data may hold "{}"
  } catch {
    return null;
  }
}

/** Every listed stock of a market with price, sparkline, label and reason. In seed (market-cap) order. */
export function getStockRows(db: Db, market: Market): StockRow[] {
  const listed = db
    .select()
    .from(stocks)
    .where(and(eq(stocks.market, market), eq(stocks.onList, true), eq(stocks.isIndex, false)))
    .orderBy(asc(stocks.id))
    .all();
  const held = heldStockIds(db, market);

  return listed.map((s) => {
    const bars = db
      .select({ close: dailyBars.close })
      .from(dailyBars)
      .where(eq(dailyBars.stockId, s.id))
      .orderBy(desc(dailyBars.date))
      .limit(SPARKLINE_BARS)
      .all()
      .map((b) => b.close);
    const price = bars[0] ?? null;
    const changePct = bars.length >= 2 ? bars[0] / bars[1] - 1 : null;

    const snap = db
      .select()
      .from(labelSnapshots)
      .where(eq(labelSnapshots.stockId, s.id))
      .orderBy(desc(labelSnapshots.tradeDate))
      .limit(1)
      .get();

    let reason: StockRow['reason'];
    const signals = snap ? parseSignals(snap.signals) : null;
    if (!snap) {
      reason = { text: NOT_ENOUGH_HISTORY, source: 'template' };
    } else {
      // A cached reason only counts if it belongs to the same trade date as the label we show.
      const cached = db.select().from(reasonCache).where(eq(reasonCache.stockId, s.id)).get();
      if (cached && cached.tradeDate === snap.tradeDate && cached.text.trim()) {
        reason = { text: cached.text, source: cached.source === 'ai' ? 'ai' : 'template' };
      } else {
        const fallback = signals
          ? templateReason({ ticker: s.ticker, name: s.name, label: snap.label as Label, score: snap.score, signals })
          : `Rule-based ${snap.label} label.`;
        reason = { text: fallback, source: 'template' };
      }
    }

    return {
      stockId: s.id,
      ticker: s.ticker,
      name: s.name,
      sector: s.sector,
      held: held.has(s.id),
      price,
      changePct,
      sparkline: bars.slice().reverse(),
      label: snap ? (snap.label as Label) : null,
      labelDate: snap?.tradeDate ?? null,
      score: snap?.score ?? null,
      signals,
      reason,
    };
  });
}

/**
 * Label changes between the snapshot at the last trade date on or before `lastVisit` and the newest snapshot.
 * Held stocks come first. Empty on a first visit.
 */
export function getLabelChangesSinceLastVisit(db: Db, market: Market): LabelChange[] {
  const lastVisit = getLastVisit(db, market);
  if (!lastVisit) return [];
  const visitDate = marketLocalDate(market, new Date(lastVisit));

  const listed = db
    .select()
    .from(stocks)
    .where(and(eq(stocks.market, market), eq(stocks.onList, true), eq(stocks.isIndex, false)))
    .orderBy(asc(stocks.id))
    .all();
  const held = heldStockIds(db, market);

  const changes: LabelChange[] = [];
  for (const s of listed) {
    const latest = db
      .select()
      .from(labelSnapshots)
      .where(eq(labelSnapshots.stockId, s.id))
      .orderBy(desc(labelSnapshots.tradeDate))
      .limit(1)
      .get();
    const baseline = db
      .select()
      .from(labelSnapshots)
      .where(and(eq(labelSnapshots.stockId, s.id), lte(labelSnapshots.tradeDate, visitDate)))
      .orderBy(desc(labelSnapshots.tradeDate))
      .limit(1)
      .get();
    if (!latest || !baseline || latest.label === baseline.label) continue;
    changes.push({
      stockId: s.id,
      ticker: s.ticker,
      name: s.name,
      from: baseline.label as Label,
      to: latest.label as Label,
      held: held.has(s.id),
      fromDate: baseline.tradeDate,
      toDate: latest.tradeDate,
    });
  }
  // Held first, then the seed order already used above
  return changes.sort((a, b) => Number(b.held) - Number(a.held));
}

export function getDashboard(db: Db, market: Market): Dashboard {
  const index = db.select().from(stocks).where(eq(stocks.ticker, MARKET_META[market].index)).get();
  const pricesAsOf = index
    ? (db
        .select({ date: dailyBars.date })
        .from(dailyBars)
        .where(eq(dailyBars.stockId, index.id))
        .orderBy(desc(dailyBars.date))
        .limit(1)
        .get()?.date ?? null)
    : null;
  const rows = getStockRows(db, market);
  const lastVisit = getLastVisit(db, market);

  return {
    market,
    stocks: rows,
    holdings: getHoldings(db, market),
    labelChangesSinceLastVisit: getLabelChangesSinceLastVisit(db, market),
    firstVisit: lastVisit === null,
    lastVisit,
    dataAsOf: {
      prices: pricesAsOf,
      labels: rows.reduce<string | null>((m, r) => (r.labelDate && (!m || r.labelDate > m) ? r.labelDate : m), null),
    },
  };
}
