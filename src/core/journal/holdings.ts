// Holdings are CALCULATED from trades, never stored (ARCHITECTURE "calculated, not stored").
// Cost basis uses the average-cost method. Relative imports only (the MCP server runs this under tsx).
//
// Aiyoh, average cost again... sell half then cost basis must halve also, I keep confusing myself leh.
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dailyBars, stocks, trades } from '../db/schema';
import { computeSectorWarnings, type SectorWarning } from '../portfolio/build';
import { MARKET_META, MICRO, type Market } from '../types';

export interface Holding {
  stockId: number;
  ticker: string;
  name: string;
  sector: string;
  qtyMicro: number;
  /** Average cost per share, major units (fees included). */
  avgCostPrice: number;
  costBasisMinor: number;
  /** Latest raw close, or null when we have no bars. */
  lastPrice: number | null;
  marketValueMinor: number | null;
  /** value / cost - 1, or null when value is unknown or cost is zero. */
  returnPct: number | null;
}

export interface HoldingsSummary {
  holdings: Holding[];
  totalValueMinor: number;
  totalCostMinor: number;
  returnPct: number | null;
  /** Market index return from the first trade date to the latest index bar. */
  indexReturnPct: number | null;
  firstTradeDate: string | null;
  sectorWarnings: SectorWarning[];
}

interface Position {
  qtyMicro: number;
  /** Running cost in minor units, kept as a float and rounded only at the edge. */
  costMinor: number;
  firstDate: string;
}

/** Replays trades in order. Sells shrink cost proportionally, so the average cost stays the same. */
function replay(rows: { stockId: number; date: string; side: string; qtyMicro: number; price: number; feeMinor: number }[]) {
  const positions = new Map<number, Position>();
  for (const t of rows) {
    const p = positions.get(t.stockId) ?? { qtyMicro: 0, costMinor: 0, firstDate: t.date };
    if (t.side === 'buy') {
      p.qtyMicro += t.qtyMicro;
      p.costMinor += (t.qtyMicro * t.price * 100) / MICRO + t.feeMinor;
    } else if (p.qtyMicro > 0) {
      const sold = Math.min(t.qtyMicro, p.qtyMicro);
      p.costMinor -= (p.costMinor / p.qtyMicro) * sold;
      p.qtyMicro -= sold;
    }
    positions.set(t.stockId, p);
  }
  return positions;
}

function allTrades(db: Db) {
  return db.select().from(trades).orderBy(asc(trades.date), asc(trades.id)).all();
}

/** Net shares currently held in one stock (micro-shares). Used to reject over-sells. */
export function heldQtyMicro(db: Db, stockId: number): number {
  const rows = allTrades(db).filter((t) => t.stockId === stockId);
  return replay(rows).get(stockId)?.qtyMicro ?? 0;
}

/** Stock ids of one market with a positive net quantity. */
export function heldStockIds(db: Db, market: Market): Set<number> {
  const inMarket = new Set(db.select({ id: stocks.id }).from(stocks).where(eq(stocks.market, market)).all().map((s) => s.id));
  const out = new Set<number>();
  for (const [stockId, p] of replay(allTrades(db).filter((t) => inMarket.has(t.stockId)))) {
    if (p.qtyMicro > 0) out.add(stockId);
  }
  return out;
}

function latestClose(db: Db, stockId: number): { date: string; close: number } | null {
  return (
    db
      .select({ date: dailyBars.date, close: dailyBars.close })
      .from(dailyBars)
      .where(eq(dailyBars.stockId, stockId))
      .orderBy(desc(dailyBars.date))
      .limit(1)
      .get() ?? null
  );
}

/** Index close on `date`, or the first later bar when `date` is not a bar day. */
function indexCloseOnOrAfter(db: Db, stockId: number, date: string): number | null {
  const row = db
    .select({ date: dailyBars.date, close: dailyBars.close })
    .from(dailyBars)
    .where(eq(dailyBars.stockId, stockId))
    .orderBy(asc(dailyBars.date))
    .all()
    .find((b) => b.date >= date);
  return row?.close ?? null;
}

export function getHoldings(db: Db, market: Market): HoldingsSummary {
  const stockRows = db.select().from(stocks).where(eq(stocks.market, market)).all();
  const byId = new Map(stockRows.map((s) => [s.id, s]));
  const positions = replay(allTrades(db).filter((t) => byId.has(t.stockId)));

  const holdings: Holding[] = [];
  for (const [stockId, p] of positions) {
    if (p.qtyMicro <= 0) continue; // fully sold
    const s = byId.get(stockId)!;
    const last = latestClose(db, stockId);
    const costBasisMinor = Math.round(p.costMinor);
    const marketValueMinor = last ? Math.round((p.qtyMicro * last.close * 100) / MICRO) : null;
    holdings.push({
      stockId,
      ticker: s.ticker,
      name: s.name,
      sector: s.sector,
      qtyMicro: p.qtyMicro,
      avgCostPrice: (p.costMinor * MICRO) / (p.qtyMicro * 100),
      costBasisMinor,
      lastPrice: last?.close ?? null,
      marketValueMinor,
      returnPct: marketValueMinor !== null && costBasisMinor > 0 ? marketValueMinor / costBasisMinor - 1 : null,
    });
  }
  holdings.sort((a, b) => (b.marketValueMinor ?? 0) - (a.marketValueMinor ?? 0));

  const totalCostMinor = holdings.reduce((s, h) => s + h.costBasisMinor, 0);
  const totalValueMinor = holdings.reduce((s, h) => s + (h.marketValueMinor ?? 0), 0);
  const firstTradeDate = holdings.length ? [...positions.values()].filter((p) => p.qtyMicro > 0).map((p) => p.firstDate).sort()[0] : null;

  // Index return: first trade date -> latest index bar.
  let indexReturnPct: number | null = null;
  const index = db.select().from(stocks).where(and(eq(stocks.ticker, MARKET_META[market].index), eq(stocks.isIndex, true))).get();
  if (index && firstTradeDate) {
    const start = indexCloseOnOrAfter(db, index.id, firstTradeDate);
    const end = latestClose(db, index.id)?.close ?? null;
    if (start && end) indexReturnPct = end / start - 1;
  }

  return {
    holdings,
    totalValueMinor,
    totalCostMinor,
    // Null (not -100%) when any holding has no price yet: a partial total would be misleading.
    returnPct: totalCostMinor > 0 && holdings.every((h) => h.marketValueMinor !== null) ? totalValueMinor / totalCostMinor - 1 : null,
    indexReturnPct,
    firstTradeDate,
    sectorWarnings: computeSectorWarnings(
      holdings.filter((h) => h.marketValueMinor !== null).map((h) => ({ sector: h.sector, amountMinor: h.marketValueMinor! })),
    ),
  };
}
