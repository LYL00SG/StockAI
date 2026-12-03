import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';
import { StockAiError } from '../errors';
import type { Bar } from '../types';
import type { MarketData } from './market-data';

const SERVER_VERSION = '0.2.0';
const CONNECT_TIMEOUT_MS = 120_000; // first run downloads pandas/yfinance via uvx
const CALL_TIMEOUT_MS = 60_000;

/** One record from `get_historical_stock_prices` with `adjusted:false` (keys confirmed by spike S2). */
interface YahooRecord {
  Date: string;
  Open: number | null;
  High: number | null;
  Low: number | null;
  Close: number | null;
  'Adj Close': number | null;
  Volume: number | null;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Pure: raw-price records (which already carry `Adj Close`) -> Bars.
 * close/open/high/low are raw; adjClose is the adjusted close. Sorted, deduped by date;
 * records without a usable close are dropped.
 */
export function parseBars(prices: unknown): Bar[] {
  if (!Array.isArray(prices)) throw new StockAiError('MARKET_DATA', 'history response has no prices array');
  const byDate = new Map<string, Bar>();
  for (const r of prices as YahooRecord[]) {
    if (!r || typeof r.Date !== 'string' || !num(r.Close)) continue;
    byDate.set(r.Date.slice(0, 10), {
      date: r.Date.slice(0, 10),
      open: num(r.Open) ? r.Open : r.Close,
      high: num(r.High) ? r.High : r.Close,
      low: num(r.Low) ? r.Low : r.Close,
      close: r.Close,
      adjClose: num(r['Adj Close']) ? r['Adj Close'] : r.Close,
      volume: num(r.Volume) ? Math.round(r.Volume) : 0,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Pure: unwrap an MCP tool result (structuredContent, else JSON in the first text block). */
export function unwrapResult(res: {
  isError?: boolean;
  structuredContent?: unknown;
  content?: { type: string; text?: string }[];
}): unknown {
  let body: unknown = res.structuredContent;
  if (body === undefined) {
    const text = res.content?.find((c) => c.type === 'text')?.text;
    if (text === undefined) throw new StockAiError('MARKET_DATA', 'empty tool result');
    try {
      body = JSON.parse(text);
    } catch {
      throw new StockAiError('MARKET_DATA', `unparseable tool result: ${text.slice(0, 120)}`);
    }
  }
  if (res.isError) {
    const err = (body as { error?: { code?: string; message?: string } })?.error;
    throw new StockAiError('MARKET_DATA', `${err?.code ?? 'ERROR'}: ${err?.message ?? 'tool call failed'}`);
  }
  return body;
}

/** Opens one MCP client (a short-lived `uvx` child). Call close() when the refresh is done. */
export async function createYahooMarketData(): Promise<MarketData> {
  const client = new Client({ name: 'stockai', version: '0.1.0' });
  const transport = new StdioClientTransport({
    command: 'uvx',
    args: ['--from', `mcp-yahoo-finance==${SERVER_VERSION}`, 'mcp-yahoo-finance'],
    env: { ...getDefaultEnvironment() },
    stderr: 'pipe',
  });
  try {
    await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS });
  } catch (e) {
    await transport.close().catch(() => {});
    throw new StockAiError('MARKET_DATA', `could not start mcp-yahoo-finance via uvx: ${(e as Error).message}`);
  }

  return {
    async getDailyBars(symbol, period) {
      let res;
      try {
        res = await client.callTool(
          { name: 'get_historical_stock_prices', arguments: { symbol, period, interval: '1d', adjusted: false } },
          { timeout: CALL_TIMEOUT_MS },
        );
      } catch (e) {
        throw new StockAiError('MARKET_DATA', `${symbol}: ${(e as Error).message}`);
      }
      const body = unwrapResult(res as Parameters<typeof unwrapResult>[0]) as { prices?: unknown };
      return parseBars(body.prices);
    },
    async close() {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
    },
  };
}
