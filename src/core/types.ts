export type Market = 'US' | 'MY';
export const MARKET_META = {
  US: { currency: 'USD', tz: 'America/New_York', closeLocal: '16:30', index: '^GSPC' },
  MY: { currency: 'MYR', tz: 'Asia/Kuala_Lumpur', closeLocal: '17:30', index: '^KLSE' },
} as const; // closeLocal = official close + 30 min buffer

export type Label = 'buy' | 'hold' | 'sell';
export type RiskLevel = 'conservative' | 'balanced' | 'aggressive';

export interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  adjClose: number;
  volume: number;
}

export interface SignalBreakdown {
  trend: number;
  momentum: number;
  rsi: number;
  volatility: number;
  values: { close: number; sma50: number; sma200: number; ret63: number; rsi14: number; vol60Ann: number };
}

export interface LabelResult {
  label: Label;
  score: number;
  signals: SignalBreakdown;
}

/** bp = basis points (1% = 100) */
export interface RiskParams {
  maxPerStockBp: number;
  maxVolAnn: number | null;
  cashBp: number;
}

export const RISK_DEFAULTS: Record<RiskLevel, RiskParams> = {
  conservative: { maxPerStockBp: 1500, maxVolAnn: 0.25, cashBp: 2000 },
  balanced: { maxPerStockBp: 2500, maxVolAnn: 0.4, cashBp: 1000 },
  aggressive: { maxPerStockBp: 3500, maxVolAnn: null, cashBp: 0 },
};

export type FeeRule = { kind: 'pct'; bp: number } | { kind: 'flat'; minor: number };
export type RecStatus = 'pending' | 'followed' | 'against' | 'ignored';

export interface RefreshStatus {
  state: 'idle' | 'running' | 'done' | 'error';
  step: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  dataAsOf: Record<Market, string | null>;
}

export const SECTOR_WARN_BP = 4000;
export const FOLLOW_WINDOW_DAYS = 3;
export const WHATIF_DAYS = 20;
export const MICRO = 1_000_000;
