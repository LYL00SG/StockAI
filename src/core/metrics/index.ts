import type { Db } from '../db/client';
import type { Market } from '../types';
import { computeMetrics } from './compute';
import { loadMetricsInput } from './metrics-repo';

export interface Metrics {
  followThrough: number | null;
  missedGain: number | null;
  guardrail: { followedRet: number | null; indexRet: number | null; pass: boolean | null };
  /** keyed by recommendation id */
  whatIf: Record<number, { ifFollowed: number | null; whatYouDid: number | null }>;
  /** keyed by trade id */
  tradeOutcome: Record<number, number | null>;
}

export function getMetrics(db: Db, market: Market): Metrics {
  return computeMetrics(loadMetricsInput(db, market));
}
