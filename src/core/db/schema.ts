import { sqliteTable, integer, text, real, primaryKey, index } from 'drizzle-orm/sqlite-core';

export const stocks = sqliteTable('stocks', {
  id: integer().primaryKey({ autoIncrement: true }),
  ticker: text().notNull().unique(),
  market: text().notNull(), // 'US' | 'MY'
  name: text().notNull(),
  sector: text().notNull(),
  onList: integer('on_list', { mode: 'boolean' }).notNull().default(true),
  isIndex: integer('is_index', { mode: 'boolean' }).notNull().default(false),
});

/** One row per stock/index per trading day. open..close are raw; adjClose is split/dividend adjusted. */
export const dailyBars = sqliteTable(
  'daily_bars',
  {
    stockId: integer('stock_id').notNull().references(() => stocks.id),
    date: text().notNull(), // YYYY-MM-DD
    open: real().notNull(),
    high: real().notNull(),
    low: real().notNull(),
    close: real().notNull(),
    adjClose: real('adj_close').notNull(),
    volume: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.stockId, t.date] })],
);

/** Numbers only: no AI text is ever stored here (PRD R1). */
export const labelSnapshots = sqliteTable(
  'label_snapshots',
  {
    stockId: integer('stock_id').notNull().references(() => stocks.id),
    tradeDate: text('trade_date').notNull(),
    label: text().notNull(), // 'buy' | 'hold' | 'sell'
    score: integer().notNull(),
    signals: text().notNull(), // JSON SignalBreakdown
  },
  (t) => [primaryKey({ columns: [t.stockId, t.tradeDate] })],
);

/** Overwritten daily. Never keep AI text beyond today (PRD R1). */
export const reasonCache = sqliteTable('reason_cache', {
  stockId: integer('stock_id').primaryKey().references(() => stocks.id),
  tradeDate: text('trade_date').notNull(),
  text: text().notNull(),
  source: text().notNull(), // 'ai' | 'template'
});

export const suggestions = sqliteTable('suggestions', {
  id: integer().primaryKey({ autoIncrement: true }),
  createdAt: text('created_at').notNull(),
  tradeDate: text('trade_date').notNull(),
  market: text().notNull(),
  budgetMinor: integer('budget_minor').notNull(),
  risk: text().notNull(),
  feeRule: text('fee_rule').notNull(), // JSON FeeRule
  cashMinor: integer('cash_minor').notNull(),
  summary: text().notNull(), // template text
});

export const suggestionLines = sqliteTable('suggestion_lines', {
  id: integer().primaryKey({ autoIncrement: true }),
  suggestionId: integer('suggestion_id').notNull().references(() => suggestions.id),
  stockId: integer('stock_id').notNull().references(() => stocks.id),
  weightBp: integer('weight_bp').notNull(),
  qtyMicro: integer('qty_micro').notNull(),
  price: real().notNull(),
  costMinor: integer('cost_minor').notNull(),
  feeMinor: integer('fee_minor').notNull(),
  tracked: integer({ mode: 'boolean' }).notNull().default(false),
});

export const recommendations = sqliteTable(
  'recommendations',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    source: text().notNull(), // 'suggestion' | 'label_flip'
    suggestionLineId: integer('suggestion_line_id').references(() => suggestionLines.id),
    stockId: integer('stock_id').notNull().references(() => stocks.id),
    action: text().notNull(), // 'buy' | 'sell'
    priceAtRec: real('price_at_rec').notNull(), // raw close
    recDate: text('rec_date').notNull(),
    deadlineDate: text('deadline_date'), // filled once the trading calendar knows it
    status: text().notNull().default('pending'), // RecStatus
    tradeId: integer('trade_id'),
  },
  (t) => [index('recommendations_stock_status_idx').on(t.stockId, t.status)],
);

export const trades = sqliteTable(
  'trades',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    date: text().notNull(),
    stockId: integer('stock_id').notNull().references(() => stocks.id),
    side: text().notNull(), // 'buy' | 'sell'
    qtyMicro: integer('qty_micro').notNull(),
    price: real().notNull(),
    feeMinor: integer('fee_minor').notNull().default(0),
    recommendationId: integer('recommendation_id'),
    source: text().notNull(), // 'app' | 'mcp'
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('trades_stock_idx').on(t.stockId, t.date)],
);

/** Keys: fee:US, fee:MY, lastVisit:US, lastVisit:MY, lastFetchAt:US, lastFetchAt:MY, risk:<level> */
export const settings = sqliteTable('settings', {
  key: text().primaryKey(),
  value: text().notNull(), // JSON
});
