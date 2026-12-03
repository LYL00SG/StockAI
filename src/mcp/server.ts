// StockAI's own MCP server over stdio. Start it from the repo root (it finds ./drizzle from the cwd):
//   npx tsx src/mcp/server.ts        (set STOCKAI_DB_PATH to point at another database)
// Rules for this folder are at the top of tools.ts: no stdout writes, no src/app imports, relative imports only.
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { getDb, type Db } from '../core/db/client';
import { callTool, descriptions, schemas } from './tools';

/** Builds the server. The database is a parameter so tests can use a temporary one. */
export function createServer(db: Db): McpServer {
  const server = new McpServer({ name: 'stockai', version: '0.1.0' });
  for (const name of Object.keys(schemas) as (keyof typeof schemas)[]) {
    server.registerTool(
      name,
      {
        description: descriptions[name],
        inputSchema: schemas[name],
        // Only log_trade changes anything; the rest are safe to call freely.
        annotations: name === 'log_trade' ? { readOnlyHint: false, destructiveHint: false } : { readOnlyHint: true },
      },
      (args: unknown) => callTool(db, name, args),
    );
  }
  return server;
}

// Start only when run directly, so tests can import createServer without opening stdio.
if (process.argv[1] && /server\.ts$/.test(process.argv[1].replaceAll('\\', '/'))) {
  const db = getDb();
  serveStdio(() => createServer(db), {
    onerror: (e) => console.error('[stockai:mcp]', e), // stderr only: stdout is the protocol
  });
  console.error('[stockai:mcp] ready (stdio)');
}
