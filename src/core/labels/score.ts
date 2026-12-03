import { annualisedVol, returnOver, rsi, sma } from '../indicators';
import type { Label, LabelResult } from '../types';

export const MIN_BARS = 210; // SMA200 plus a margin

/**
 * Proposed rule (thresholds are sanity-checked by scripts/label-sanity.ts, not tuned):
 *  trend      -2..2: price vs SMA50 (+/-1) and SMA50 vs SMA200 (+/-1)
 *  momentum   +1 if 3-month return > +5%, -1 if < -5%
 *  rsi        +1 if RSI14 < 30 (oversold), -1 if > 70 (overbought)
 *  volatility -1 if 60-day annualised vol > 50%
 * score = sum (-4..4). buy >= 2, sell <= -2, else hold,
 * with hysteresis: a previous buy stays buy while score >= 1, a previous sell stays sell while score <= -1.
 * Runs on adjusted closes. Pure and deterministic.
 */
export function computeLabel(adjCloses: number[], prev: Label | null): LabelResult | null {
  if (adjCloses.length < MIN_BARS) return null;
  const close = adjCloses[adjCloses.length - 1];
  const sma50 = sma(adjCloses, 50);
  const sma200 = sma(adjCloses, 200);
  const ret63 = returnOver(adjCloses, 63);
  const rsi14 = rsi(adjCloses, 14);
  const vol60Ann = annualisedVol(adjCloses, 60);
  if (sma50 === null || sma200 === null || ret63 === null || rsi14 === null || vol60Ann === null) return null;

  const trend = (close > sma50 ? 1 : -1) + (sma50 > sma200 ? 1 : -1);
  const momentum = ret63 > 0.05 ? 1 : ret63 < -0.05 ? -1 : 0;
  const rsiSignal = rsi14 < 30 ? 1 : rsi14 > 70 ? -1 : 0;
  const volatility = vol60Ann > 0.5 ? -1 : 0;
  const score = trend + momentum + rsiSignal + volatility;

  let label: Label = score >= 2 ? 'buy' : score <= -2 ? 'sell' : 'hold';
  if (prev === 'buy' && score >= 1) label = 'buy';
  if (prev === 'sell' && score <= -1) label = 'sell';

  return {
    label,
    score,
    signals: { trend, momentum, rsi: rsiSignal, volatility, values: { close, sma50, sma200, ret63, rsi14, vol60Ann } },
  };
}
