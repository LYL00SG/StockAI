// StockAI's own MCP tools (PRD story 10). Plain functions over the shared core, so they can be tested
// without any MCP transport. Relative imports only (tsx runs this without path aliases).
//
// RULES for everything under src/mcp:
//  - NEVER write to stdout (console.log, process.stdout): stdout carries the MCP protocol. Use console.error.
//  - NEVER import from src/app, or anything that imports 'server-only' or the Go writer.
//  - This server only reads SQLite. It never calls Yahoo or the AI; a missing reason falls back to the template.
//
// Aiyoh, "never write to stdout" ah... Mark Lee habit is always console.log one, now must change liao.
import { z } from 'zod';
import type { Db } from '../core/db/client';
import { StockAiError } from '../core/errors';
import { getHoldings } from '../core/journal/holdings';
import { logTrade } from '../core/journal/trades-repo';
import { getStockRows } from '../core/queries/dashboard';
import { getJournal } from '../core/queries/journal';
import { getLatestSuggestion } from '../core/queries/suggestion';
import { getMetrics } from '../core/metrics/index';

export type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const market = z.enum(['US', 'MY']).describe('"US" for NYSE/Nasdaq stocks in USD, "MY" for Bursa Malaysia stocks in MYR.');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');

export const schemas = {
  list_stocks: z.object({
    market,
    ticker: z.string().optional().describe('Only this stock, with the numbers behind its label (use this for "why is X a sell?"). Example: "NVDA" or "1155.KL".'),
    label: z.enum(['buy', 'hold', 'sell']).optional().describe('Only stocks with this label.'),
  }),
  get_latest_suggestion: z.object({ market }),
  get_holdings: z.object({ market }),
  get_journal: z.object({
    market,
    since: dateStr.optional().describe('Only entries on or after this date (YYYY-MM-DD), e.g. to answer "what did I ignore last week?".'),
  }),
  get_metrics: z.object({ market }),
  log_trade: z.object({
    ticker: z.string().describe('Ticker as listed, e.g. "AAPL" or "1155.KL".'),
    side: z.enum(['buy', 'sell']),
    quantity: z.number().positive().describe('Number of shares. Fractions allowed, up to 6 decimal places.'),
    price: z.number().positive().describe('Price per share, in the market currency (USD or MYR).'),
    date: dateStr.optional().describe('Trade date YYYY-MM-DD. Defaults to today in the stock\'s market.'),
    fee: z.number().min(0).optional().describe('Total fee for the trade in the market currency. Defaults to 0.'),
    recommendationId: z.number().int().positive().optional().describe('Link to a specific recommendation id from get_journal. Omit to match the oldest open one automatically.'),
  }),
} as const;

export const descriptions: Record<keyof typeof schemas, string> = {
  list_stocks:
    'List the stocks on the short list for a market with their buy/hold/sell label, the one-line reason, price and daily change. Pass `ticker` to get one stock with the numbers behind its label.',
  get_latest_suggestion: 'The most recent suggested portfolio for a market: lines with quantity and cost, cash kept, and sector warnings. Null if none yet.',
  get_holdings: 'Current holdings in a market, calculated from recorded trades: value, return, the index return over the same period, and sector warnings.',
  get_journal:
    'The journal for a market: each recommendation with its status (pending, followed, went against, ignored) and 20-day "what if" return, plus recorded trades and headline metrics.',
  get_metrics: 'Headline success metrics for a market: follow-through rate, missed gain, and whether followed trades beat the market index. Null means not enough data yet.',
  log_trade:
    'Record a trade you made at your broker in the journal. It is linked to a matching recommendation when there is one. The same validation as the in-app journal applies.',
};

const ok = (data: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });

/** Validation problems and known errors come back as isError results the AI can read and explain. */
export function fail(e: unknown): ToolResult {
  if (e instanceof StockAiError) {
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: { code: e.code, message: e.message } }) }] };
  }
  if (e instanceof z.ZodError) {
    const message = e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: { code: 'VALIDATION', message } }) }] };
  }
  console.error('[stockai:mcp]', e); // stderr only
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: { code: 'INTERNAL', message: 'Something went wrong.' } }) }] };
}

type Args<K extends keyof typeof schemas> = z.infer<(typeof schemas)[K]>;

export const handlers = {
  list_stocks(db: Db, a: Args<'list_stocks'>): ToolResult {
    let rows = getStockRows(db, a.market);
    if (a.ticker) {
      const wanted = a.ticker.trim().toUpperCase();
      rows = rows.filter((r) => r.ticker.toUpperCase() === wanted);
      if (rows.length === 0) throw new StockAiError('UNKNOWN_TICKER', `"${a.ticker}" is not on the ${a.market} list.`);
    }
    if (a.label) rows = rows.filter((r) => r.label === a.label);
    return ok({
      market: a.market,
      stocks: rows.map((r) => ({
        ticker: r.ticker,
        name: r.name,
        sector: r.sector,
        held: r.held,
        label: r.label,
        labelDate: r.labelDate,
        reason: r.reason.text,
        reasonSource: r.reason.source,
        price: r.price,
        changePct: r.changePct,
        ...(a.ticker ? { score: r.score, signals: r.signals } : {}),
      })),
    });
  },

  get_latest_suggestion(db: Db, a: Args<'get_latest_suggestion'>): ToolResult {
    return ok(getLatestSuggestion(db, a.market));
  },

  get_holdings(db: Db, a: Args<'get_holdings'>): ToolResult {
    return ok(getHoldings(db, a.market));
  },

  get_journal(db: Db, a: Args<'get_journal'>): ToolResult {
    return ok(getJournal(db, a.market, a.since));
  },

  get_metrics(db: Db, a: Args<'get_metrics'>): ToolResult {
    return ok(getMetrics(db, a.market));
  },

  log_trade(db: Db, a: Args<'log_trade'>): ToolResult {
    // The one write tool. Same function as the journal form, so the rows are identical (source 'mcp').
    return ok(logTrade(db, { ...a, source: 'mcp' }));
  },
} satisfies { [K in keyof typeof schemas]: (db: Db, args: Args<K>) => ToolResult };

/** Validates raw arguments, runs a handler, and turns any failure into an isError result. Used by tests and the server. */
export function callTool(db: Db, name: string, rawArgs: unknown): ToolResult {
  try {
    if (!(name in handlers)) throw new StockAiError('UNKNOWN_TOOL', `Unknown tool "${name}".`);
    const key = name as keyof typeof schemas;
    const args = schemas[key].parse(rawArgs ?? {});
    // The handler for `key` accepts exactly what schemas[key] produced.
    return (handlers[key] as (db: Db, a: unknown) => ToolResult)(db, args);
  } catch (e) {
    return fail(e);
  }
}
