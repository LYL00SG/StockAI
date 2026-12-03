import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveDbPath } from './client';

const DEFAULT = join(process.cwd(), 'data', 'stockai.db');

describe('resolveDbPath', () => {
  it('prefers an explicit path, then the env var, then the default', () => {
    expect(resolveDbPath('/x/a.db', { STOCKAI_DB_PATH: '/y/b.db' })).toBe('/x/a.db');
    expect(resolveDbPath(undefined, { STOCKAI_DB_PATH: '/y/b.db' })).toBe('/y/b.db');
    expect(resolveDbPath(undefined, {})).toBe(DEFAULT);
  });

  it('treats an empty STOCKAI_DB_PATH (as copied from .env.example) as unset', () => {
    expect(resolveDbPath(undefined, { STOCKAI_DB_PATH: '' })).toBe(DEFAULT);
  });
});
