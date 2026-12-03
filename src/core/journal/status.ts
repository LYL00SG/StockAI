import type { Db } from '../db/client';
import type { Market } from '../types';

// TODO Track B: real implementations. Signatures are frozen (see plan "File ownership").

export function updateRecommendationStatuses(_db: Db, _market: Market, _days: string[]): void {
  // stub
}

/** Compares snapshot(tradeDate) vs the previous snapshot for held stocks. */
export function createLabelFlipRecs(_db: Db, _market: Market, _tradeDate: string): void {
  // stub
}
