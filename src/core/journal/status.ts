// Real implementations (Track B). Signatures were frozen in Phase 0; `updateRecommendationStatuses`
// only gained an OPTIONAL 4th argument (`now`), so Track A's 3-argument calls still work.
// Relative imports only.
//
// Aiyoh, "ignored" must wait until the deadline day really finish, cannot simply mark first, later user trade then how?
import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dailyBars, labelSnapshots, recommendations, stocks, trades } from '../db/schema';
import { addTradingDays } from '../calendar';
import { FOLLOW_WINDOW_DAYS, type Label, type Market } from '../types';
import { heldStockIds } from './holdings';
import { marketLocalDate } from './local-date';

/**
 * Settles pending recommendations for one market.
 *
 * - Fills in `deadline_date` (3rd trading day after `rec_date`) once the calendar knows it.
 * - A linked trade: same side as the recommendation -> `followed`, opposite side -> `against`.
 * - No trade and the deadline day is over -> `ignored`. "Over" means a later trading day already exists in `days`,
 *   or the market-local date is already past the deadline. A trade ON the deadline day still counts.
 * - Finished recommendations (followed, against, ignored) are never touched again.
 *
 * `days` is the sorted trading calendar from the market's index bars. `now` is only for tests.
 */
export function updateRecommendationStatuses(db: Db, market: Market, days: string[], now: Date = new Date()): void {
  const marketStockIds = db.select({ id: stocks.id }).from(stocks).where(eq(stocks.market, market)).all().map((s) => s.id);
  if (marketStockIds.length === 0) return;

  const pending = db
    .select()
    .from(recommendations)
    .where(and(eq(recommendations.status, 'pending'), inArray(recommendations.stockId, marketStockIds)))
    .orderBy(asc(recommendations.id))
    .all();

  const lastDay = days.length ? days[days.length - 1] : null;
  const today = marketLocalDate(market, now);

  db.transaction((tx) => {
    for (const rec of pending) {
      const deadline = rec.deadlineDate ?? addTradingDays(days, rec.recDate, FOLLOW_WINDOW_DAYS);
      if (deadline && deadline !== rec.deadlineDate) {
        tx.update(recommendations).set({ deadlineDate: deadline }).where(eq(recommendations.id, rec.id)).run();
      }

      // The linked trade: explicit trade_id, else any trade pointing at this recommendation.
      const linked = rec.tradeId
        ? tx.select().from(trades).where(eq(trades.id, rec.tradeId)).get()
        : tx.select().from(trades).where(eq(trades.recommendationId, rec.id)).orderBy(asc(trades.date), asc(trades.id)).limit(1).get();

      if (linked && (!deadline || linked.date <= deadline)) {
        const status = linked.side === rec.action ? 'followed' : 'against';
        tx.update(recommendations).set({ status, tradeId: linked.id }).where(eq(recommendations.id, rec.id)).run();
        continue;
      }

      const deadlineOver = deadline !== null && ((lastDay !== null && lastDay > deadline) || today > deadline);
      if (deadlineOver) {
        tx.update(recommendations).set({ status: 'ignored' }).where(eq(recommendations.id, rec.id)).run();
      }
    }
  });
}

/**
 * Compares the label snapshot at `tradeDate` with the previous snapshot, for stocks you currently HOLD.
 * A change to buy or sell creates a recommendation (source 'label_flip', price = raw close at `tradeDate`).
 * A change to hold creates nothing. Safe to call again for the same date: it never duplicates.
 */
export function createLabelFlipRecs(db: Db, market: Market, tradeDate: string): void {
  const held = heldStockIds(db, market);
  if (held.size === 0) return;

  db.transaction((tx) => {
    for (const stockId of held) {
      const latest = tx
        .select()
        .from(labelSnapshots)
        .where(and(eq(labelSnapshots.stockId, stockId), eq(labelSnapshots.tradeDate, tradeDate)))
        .get();
      if (!latest) continue;

      const previous = tx
        .select()
        .from(labelSnapshots)
        .where(and(eq(labelSnapshots.stockId, stockId), lt(labelSnapshots.tradeDate, tradeDate)))
        .orderBy(desc(labelSnapshots.tradeDate))
        .limit(1)
        .get();
      if (!previous || previous.label === latest.label) continue;

      const next = latest.label as Label;
      if (next === 'hold') continue; // a move to hold is not an action

      const already = tx
        .select({ id: recommendations.id })
        .from(recommendations)
        .where(
          and(
            eq(recommendations.stockId, stockId),
            eq(recommendations.source, 'label_flip'),
            eq(recommendations.recDate, tradeDate),
          ),
        )
        .get();
      if (already) continue;

      const bar = tx
        .select({ close: dailyBars.close })
        .from(dailyBars)
        .where(and(eq(dailyBars.stockId, stockId), eq(dailyBars.date, tradeDate)))
        .get();
      if (!bar) continue; // no raw price for that day, cannot compute a "what if" later

      tx.insert(recommendations)
        .values({
          source: 'label_flip',
          suggestionLineId: null,
          stockId,
          action: next,
          priceAtRec: bar.close,
          recDate: tradeDate,
          deadlineDate: null,
          status: 'pending',
          tradeId: null,
        })
        .run();
    }
  });
}
