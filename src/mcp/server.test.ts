import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, type Db } from '../core/db/client';
import { labelSnapshots, trades } from '../core/db/schema';
import { logTrade, recordTrade } from '../core/journal/trades-repo';
import { addBars, addRec, addSnapshot, stockIdOf } from '../core/journal/test-db';
import { seed } from '../../scripts/seed';
import { createServer } from './server';
import { callTool, schemas, type ToolResult } from './tools';

const NOW = new Date('2026-12-03T10:00:00Z');
const MICRO = 1_000_000;

function freshDb(): { db: Db; path: string } {
  const path = join(mkdtempSync(join(tmpdir(), 'stockai-mcp-')), 'test.db');
  const db = getDb(path);
  seed(db);
  return { db, path };
}

/** AAPL held and labelled sell (was hold), MSFT labelled buy, a few prices. */
function populate(db: Db) {
  recordTrade(db, { ticker: 'AAPL', side: 'buy', qtyMicro: 2 * MICRO, price: 100, date: '2026-11-20', source: 'app' }, NOW);
  for (const t of ['AAPL', 'MSFT']) addBars(db, t, { '2026-12-01': 100, '2026-12-02': 110 });
  addSnapshot(db, 'AAPL', '2026-12-01', 'hold');
  addSnapshot(db, 'AAPL', '2026-12-02', 'sell');
  addSnapshot(db, 'MSFT', '2026-12-02', 'buy');
  db.update(labelSnapshots)
    .set({ signals: JSON.stringify({ trend: -2, momentum: -1, rsi: 0, volatility: 0, values: { close: 110, sma50: 120, sma200: 130, ret63: -0.1, rsi14: 40, vol60Ann: 0.3 } }) })
    .where(and(eq(labelSnapshots.stockId, stockIdOf(db, 'AAPL')), eq(labelSnapshots.tradeDate, '2026-12-02')))
    .run();
}

const json = (r: ToolResult) => JSON.parse(r.content[0].text);

/** What the MCP client hands back from callTool (only the parts we read). */
type ClientResult = { isError?: boolean; content: { text: string }[] };

let db: Db;
beforeEach(() => {
  db = freshDb().db;
});

describe('tool handlers', () => {
  it('list_stocks returns label, reason and price for the market', () => {
    populate(db);
    const out = json(callTool(db, 'list_stocks', { market: 'US' }));
    expect(out.market).toBe('US');
    expect(out.stocks).toHaveLength(25);
    const aapl = out.stocks.find((s: { ticker: string }) => s.ticker === 'AAPL');
    expect(aapl).toMatchObject({ label: 'sell', held: true, price: 110, reasonSource: 'template' });
    expect(aapl.reason.length).toBeGreaterThan(0);
    expect(aapl.signals).toBeUndefined(); // only on a single-ticker lookup
  });

  it('list_stocks can filter by label ("US stocks labelled sell")', () => {
    populate(db);
    const out = json(callTool(db, 'list_stocks', { market: 'US', label: 'sell' }));
    expect(out.stocks.map((s: { ticker: string }) => s.ticker)).toEqual(['AAPL']);
  });

  it('list_stocks with a ticker adds the numbers behind the label ("why is AAPL a sell?"), case-insensitively', () => {
    populate(db);
    const out = json(callTool(db, 'list_stocks', { market: 'US', ticker: 'aapl' }));
    expect(out.stocks).toHaveLength(1);
    expect(out.stocks[0]).toMatchObject({ ticker: 'AAPL', label: 'sell', score: expect.any(Number) });
    expect(out.stocks[0].signals.values).toMatchObject({ sma50: 120, sma200: 130, ret63: -0.1 });
  });

  it('list_stocks with an unknown ticker is an error the AI can read', () => {
    const r = callTool(db, 'list_stocks', { market: 'US', ticker: 'NOPE' });
    expect(r.isError).toBe(true);
    expect(json(r).error).toMatchObject({ code: 'UNKNOWN_TICKER' });
  });

  it('get_latest_suggestion is null before any suggestion exists', () => {
    expect(json(callTool(db, 'get_latest_suggestion', { market: 'US' }))).toBeNull();
  });

  it('get_holdings reports value and return from recorded trades', () => {
    populate(db);
    const out = json(callTool(db, 'get_holdings', { market: 'US' }));
    expect(out.holdings).toHaveLength(1);
    expect(out).toMatchObject({ totalCostMinor: 20_000, totalValueMinor: 22_000 });
  });

  it('get_journal returns recommendations and trades, and filters by since', () => {
    populate(db);
    addRec(db, 'AAPL', { recDate: '2026-11-25', status: 'ignored' });
    addRec(db, 'AAPL', { recDate: '2026-12-02', action: 'sell' });
    expect(json(callTool(db, 'get_journal', { market: 'US' })).recommendations).toHaveLength(2);
    const recent = json(callTool(db, 'get_journal', { market: 'US', since: '2026-12-01' }));
    expect(recent.recommendations).toHaveLength(1);
    expect(recent.recommendations[0]).toMatchObject({ ticker: 'AAPL', action: 'sell', status: 'pending' });
  });

  it('get_metrics works even before there is data (nulls, not errors)', () => {
    const r = callTool(db, 'get_metrics', { market: 'MY' });
    expect(r.isError).toBeUndefined();
    expect(json(r)).toHaveProperty('followThrough');
  });

  it('only the log_trade tool writes, and the other tools leave the trades table alone', () => {
    populate(db);
    const before = db.select().from(trades).all().length;
    for (const name of ['list_stocks', 'get_latest_suggestion', 'get_holdings', 'get_journal', 'get_metrics']) {
      callTool(db, name, { market: 'US' });
    }
    expect(db.select().from(trades).all()).toHaveLength(before);
  });
});

describe('log_trade (PRD story 10)', () => {
  const args = { ticker: 'MSFT', side: 'buy', quantity: 1.5, price: 400, date: '2026-12-02', fee: 0.75 };

  it('creates a journal entry identical to one made with the in-app function, apart from source', () => {
    const r = callTool(db, 'log_trade', args);
    expect(r.isError).toBeUndefined();
    const viaTool = db.select().from(trades).where(eq(trades.id, json(r).tradeId)).get()!;
    const viaApp = db.select().from(trades).where(eq(trades.id, logTrade(db, { ...args, side: 'buy', source: 'app' }, NOW).tradeId)).get()!;
    const strip = ({ id, createdAt, source, ...rest }: typeof viaTool) => rest; // eslint-disable-line @typescript-eslint/no-unused-vars
    expect(strip(viaTool)).toEqual(strip(viaApp));
    expect(viaTool).toMatchObject({ source: 'mcp', qtyMicro: 1_500_000, feeMinor: 75 });
  });

  it('links to a matching recommendation and reports the status', () => {
    const recId = addRec(db, 'MSFT', { recDate: '2026-12-01' });
    const out = json(callTool(db, 'log_trade', args));
    expect(out).toMatchObject({ recommendationId: recId, status: 'followed' });
  });

  it('returns isError (not an exception) for an unknown ticker, an index and an over-sell', () => {
    for (const bad of [{ ...args, ticker: 'NOPE' }, { ...args, ticker: '^GSPC' }, { ...args, side: 'sell' }]) {
      const r = callTool(db, 'log_trade', bad);
      expect(r.isError).toBe(true);
      expect(json(r).error.message.length).toBeGreaterThan(0);
    }
    expect(db.select().from(trades).all()).toEqual([]);
  });

  it('rejects malformed arguments before touching the database', () => {
    for (const bad of [{ ...args, quantity: 0 }, { ...args, price: -1 }, { ...args, date: '03/12/2026' }, { ...args, side: 'hold' }, { ticker: 'MSFT' }]) {
      const r = callTool(db, 'log_trade', bad);
      expect(r.isError).toBe(true);
      expect(json(r).error.code).toBe('VALIDATION');
    }
    expect(db.select().from(trades).all()).toEqual([]);
  });

  it('a date in the future is rejected', () => {
    const r = callTool(db, 'log_trade', { ...args, date: '2099-01-01' });
    expect(r.isError).toBe(true);
    expect(json(r).error.message).toMatch(/future/);
  });
});

describe('callTool', () => {
  it('rejects unknown tools and bad markets', () => {
    expect(json(callTool(db, 'delete_everything', {})).error.code).toBe('UNKNOWN_TOOL');
    expect(json(callTool(db, 'get_holdings', { market: 'JP' })).error.code).toBe('VALIDATION');
    expect(callTool(db, 'get_holdings', undefined).isError).toBe(true);
  });

  it('has exactly the 6 tools of the plan, and writes nothing to stdout', () => {
    expect(Object.keys(schemas).sort()).toEqual(['get_holdings', 'get_journal', 'get_latest_suggestion', 'get_metrics', 'list_stocks', 'log_trade']);
    const spy = vi.spyOn(process.stdout, 'write');
    callTool(db, 'get_holdings', { market: 'US' });
    callTool(db, 'nope', {});
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('createServer builds a server without starting stdio', () => {
    expect(createServer(db)).toBeDefined();
  });
});

describe('over real stdio (a spawned server and the MCP client)', () => {
  it('lists the 6 tools, answers a question and logs a trade', async () => {
    const { db: fileDb, path } = freshDb();
    populate(fileDb);

    const transport = new StdioClientTransport({
      command: 'npx',
      args: ['tsx', 'src/mcp/server.ts'],
      cwd: process.cwd(),
      env: { ...getDefaultEnvironment(), STOCKAI_DB_PATH: path },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stockai-test', version: '0.0.0' });
    await client.connect(transport, { timeout: 30_000 });
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name).sort()).toEqual(Object.keys(schemas).sort());

      const list = (await client.callTool({ name: 'list_stocks', arguments: { market: 'US', label: 'sell' } })) as ClientResult;
      expect(JSON.parse(list.content[0].text).stocks.map((s: { ticker: string }) => s.ticker)).toEqual(['AAPL']);

      const logged = (await client.callTool({
        name: 'log_trade',
        arguments: { ticker: 'MSFT', side: 'buy', quantity: 0.5, price: 400, date: '2026-12-02' },
      })) as ClientResult;
      expect(logged.isError).toBeFalsy();
      // The row is visible to the OTHER process too (same SQLite file, WAL mode)
      const rows = fileDb.select().from(trades).where(eq(trades.stockId, stockIdOf(fileDb, 'MSFT'))).all();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ source: 'mcp', qtyMicro: 500_000 });

      const bad = (await client.callTool({ name: 'log_trade', arguments: { ticker: 'NOPE', side: 'buy', quantity: 1, price: 1, date: '2026-12-02' } })) as ClientResult;
      expect(bad.isError).toBe(true);
    } finally {
      await client.close();
    }
  }, 60_000);
});
