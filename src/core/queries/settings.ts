// Settings reads and writes: fee rule per market, risk-level overrides. Keys: fee:US, fee:MY, risk:<level>.
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { settings } from '../db/schema';
import { StockAiError } from '../errors';
import { RISK_DEFAULTS, type FeeRule, type Market, type RiskLevel, type RiskParams } from '../types';

const DEFAULT_FEE: FeeRule = { kind: 'pct', bp: 0 };

function readJson(db: Db, key: string): unknown {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row) return undefined;
  try {
    return JSON.parse(row.value);
  } catch {
    return undefined; // a corrupt value falls back to the default instead of breaking the page
  }
}

function writeJson(db: Db, key: string, value: unknown): void {
  const text = JSON.stringify(value);
  db.insert(settings).values({ key, value: text }).onConflictDoUpdate({ target: settings.key, set: { value: text } }).run();
}

export function parseFeeRule(v: unknown): FeeRule {
  const r = v as { kind?: unknown; bp?: unknown; minor?: unknown } | null;
  if (r && r.kind === 'pct' && Number.isInteger(r.bp) && (r.bp as number) >= 0 && (r.bp as number) <= 10000) {
    return { kind: 'pct', bp: r.bp as number };
  }
  if (r && r.kind === 'flat' && Number.isInteger(r.minor) && (r.minor as number) >= 0) {
    return { kind: 'flat', minor: r.minor as number };
  }
  throw new StockAiError('VALIDATION', 'Fee must be a percentage (0-100%) or a flat amount of 0 or more.');
}

/** The fee rule for a market. Defaults to 0%. */
export function getFeeRule(db: Db, market: Market): FeeRule {
  const v = readJson(db, `fee:${market}`);
  try {
    return v === undefined ? DEFAULT_FEE : parseFeeRule(v);
  } catch {
    return DEFAULT_FEE;
  }
}

export function setFeeRule(db: Db, market: Market, rule: unknown): FeeRule {
  const parsed = parseFeeRule(rule);
  writeJson(db, `fee:${market}`, parsed);
  return parsed;
}

/** Risk parameters: the PRD defaults, with any saved override (`risk:<level>`) merged on top. */
export function getRiskParams(db: Db, level: RiskLevel): RiskParams {
  const base = RISK_DEFAULTS[level];
  const o = readJson(db, `risk:${level}`) as Partial<RiskParams> | undefined;
  if (!o || typeof o !== 'object') return base;
  return {
    maxPerStockBp: Number.isInteger(o.maxPerStockBp) && o.maxPerStockBp! > 0 && o.maxPerStockBp! <= 10000 ? o.maxPerStockBp! : base.maxPerStockBp,
    maxVolAnn: o.maxVolAnn === null ? null : typeof o.maxVolAnn === 'number' && o.maxVolAnn > 0 ? o.maxVolAnn : base.maxVolAnn,
    cashBp: Number.isInteger(o.cashBp) && o.cashBp! >= 0 && o.cashBp! <= 10000 ? o.cashBp! : base.cashBp,
  };
}
