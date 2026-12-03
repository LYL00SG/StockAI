// NOTE: do NOT add `import 'server-only'` here — this file is shared with the MCP server (tsx), where it would throw.
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as schema from './schema';

export type Db = BetterSQLite3Database<typeof schema>;

/** The underlying better-sqlite3 handle (for prepared statements). Present on every db from getDb(). */
export const clientOf = (db: Db): Database.Database => (db as unknown as { $client: Database.Database }).$client;

const g = globalThis as unknown as { __stockaiDbs?: Map<string, Db> };

/**
 * Explicit path, else STOCKAI_DB_PATH, else data/stockai.db. Empty strings count as unset:
 * `.env.example` ships `STOCKAI_DB_PATH=` and SQLite would treat '' as a throwaway temp database.
 */
export function resolveDbPath(path?: string, env: Record<string, string | undefined> = process.env): string {
  return path || env.STOCKAI_DB_PATH || join(process.cwd(), 'data', 'stockai.db');
}

/** Singleton per path (survives Next hot reload). Migrations run synchronously on first open. */
export function getDb(path?: string): Db {
  const dbPath = resolveDbPath(path);
  const dbs = (g.__stockaiDbs ??= new Map());
  const existing = dbs.get(dbPath);
  if (existing) return existing;

  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle({ client: sqlite, schema });
  // Resolved from cwd: processes using this module must run with cwd = repo root.
  migrate(db, { migrationsFolder: join(process.cwd(), 'drizzle') });
  dbs.set(dbPath, db);
  return db;
}
