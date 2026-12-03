import type { Db } from '../db/client';
import type { Market } from '../types';

export interface Metrics {
  followThrough: number | null;
  missedGain: number | null;
  guardrail: { followedRet: number | null; indexRet: number | null; pass: boolean | null };
  /** keyed by recommendation id */
  whatIf: Record<number, { ifFollowed: number | null; whatYouDid: number | null }>;
  /** keyed by trade id */
  tradeOutcome: Record<number, number | null>;
}

// TODO Track A (1A.8): real implementation. Signature is frozen.
export function getMetrics(_db: Db, _market: Market): Metrics {
  return {
    followThrough: null,
    missedGain: null,
    guardrail: { followedRet: null, indexRet: null, pass: null },
    whatIf: {},
    tradeOutcome: {},
  };
}
