import { addTradingDays } from '../calendar';
import { WHATIF_DAYS } from '../types';
import type { Metrics } from './index';

export interface RecInput {
  id: number;
  stockId: number;
  action: 'buy' | 'sell';
  priceAtRec: number; // raw close
  recDate: string;
  status: 'pending' | 'followed' | 'against' | 'ignored';
  tradeId: number | null;
}

export interface TradeInput {
  id: number;
  stockId: number;
  side: 'buy' | 'sell';
  date: string;
  price: number;
}

export interface MetricsInput {
  recs: RecInput[];
  trades: TradeInput[];
  /** Sorted trading days of the market (from the index bars). */
  days: string[];
  /** Raw close of a stock on an exact trading day, or null if unknown. */
  closeOf: (stockId: number, date: string) => number | null;
  /** Raw index close on `date`, or the last known one before it; null if none. */
  indexCloseOnOrBefore: (date: string) => number | null;
}

const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sign = (side: 'buy' | 'sell') => (side === 'buy' ? 1 : -1);

/**
 * All returns are fractions (0.05 = 5%) measured WHATIF_DAYS trading days after the start date,
 * on raw closes, because trades happen at raw prices. A sell's "return" is the loss avoided, i.e. the negated move.
 * Dividends are ignored in v1. Anything whose window hasn't completed yet is null.
 */
export function computeMetrics(input: MetricsInput): Metrics {
  const { recs, trades, days, closeOf, indexCloseOnOrBefore } = input;

  /** Raw price move over the window starting at `from` with entry price `entry`. */
  const move = (stockId: number, from: string, entry: number): number | null => {
    const end = addTradingDays(days, from, WHATIF_DAYS);
    if (!end || entry <= 0) return null;
    const c = closeOf(stockId, end);
    return c === null ? null : c / entry - 1;
  };

  // ---- trades: outcome over 20 trading days, signed by side
  const tradeOutcome: Metrics['tradeOutcome'] = {};
  for (const t of trades) {
    const m = move(t.stockId, t.date, t.price);
    tradeOutcome[t.id] = m === null ? null : sign(t.side) * m;
  }

  // ---- recommendations: what if followed vs what you did
  const whatIf: Metrics['whatIf'] = {};
  const ignoredGains: number[] = [];
  for (const r of recs) {
    const m = move(r.stockId, r.recDate, r.priceAtRec);
    const ifFollowed = m === null ? null : sign(r.action) * m;
    let whatYouDid: number | null;
    switch (r.status) {
      case 'followed':
        whatYouDid = ifFollowed;
        break;
      case 'against':
        whatYouDid = ifFollowed === null ? null : -ifFollowed;
        break;
      case 'ignored':
        whatYouDid = ifFollowed === null ? null : 0; // held cash
        break;
      default:
        whatYouDid = null; // pending: not decided yet
    }
    whatIf[r.id] = { ifFollowed, whatYouDid };
    if (r.status === 'ignored' && ifFollowed !== null) ignoredGains.push(ifFollowed);
  }

  // ---- follow-through: followed / (followed + against + ignored); pending excluded
  const decided = recs.filter((r) => r.status !== 'pending');
  const followThrough = decided.length ? recs.filter((r) => r.status === 'followed').length / decided.length : null;

  // ---- missed gain: mean "if followed" return of ignored recommendations, vs holding cash (0)
  const missedGain = mean(ignoredGains);

  // ---- guardrail: followed BUY trades vs the index over the same windows
  const tradeById = new Map(trades.map((t) => [t.id, t]));
  const stockRets: number[] = [];
  const indexRets: number[] = [];
  for (const r of recs) {
    if (r.status !== 'followed' || r.action !== 'buy' || r.tradeId === null) continue;
    const t = tradeById.get(r.tradeId);
    if (!t) continue;
    const ret = tradeOutcome[t.id];
    const end = addTradingDays(days, t.date, WHATIF_DAYS);
    const i0 = indexCloseOnOrBefore(t.date);
    const i1 = end ? indexCloseOnOrBefore(end) : null;
    if (ret === null || ret === undefined || i0 === null || i1 === null || i0 <= 0) continue;
    stockRets.push(ret);
    indexRets.push(i1 / i0 - 1);
  }
  const followedRet = mean(stockRets);
  const indexRet = mean(indexRets);
  const pass = followedRet === null || indexRet === null ? null : followedRet >= indexRet;

  return { followThrough, missedGain, guardrail: { followedRet, indexRet, pass }, whatIf, tradeOutcome };
}
