// Pure portfolio builder (1B.2). No DB, no I/O: plain objects in, plain objects out.
// Relative imports only, so tsx can run it without path aliases.
//
// Aiyoh, so many rounding steps, one wrong floor and the whole budget bocor. Must be careful, hor.
import { StockAiError } from '../errors';
import { MICRO, SECTOR_WARN_BP, type FeeRule, type Label, type RiskParams } from '../types';

export interface Candidate {
  stockId: number;
  ticker: string;
  sector: string;
  /** Latest raw close, in major units (dollars/ringgit). */
  price: number;
  /** Annualised 60-day volatility, e.g. 0.32 = 32%. */
  vol60Ann: number;
  label: Label;
}

export interface BuildInput {
  /** Budget in minor units (cents or sen). */
  budgetMinor: number;
  risk: RiskParams;
  fee: FeeRule;
  candidates: Candidate[];
}

export interface PortfolioLine {
  stockId: number;
  ticker: string;
  sector: string;
  /** Share of the *investable* amount (budget minus the cash kept), in basis points. */
  weightBp: number;
  /** Integer micro-shares (1 share = 1_000_000), rounded down. */
  qtyMicro: number;
  price: number;
  costMinor: number;
  feeMinor: number;
}

export interface SectorWarning {
  sector: string;
  /** Share of the invested amount (sum of line costs), in basis points. */
  shareBp: number;
}

export interface BuildResult {
  lines: PortfolioLine[];
  /** budget - sum(cost + fee). Always >= 0. */
  cashMinor: number;
  sectorWarnings: SectorWarning[];
}

// qty * price * 100 must stay under 2^53. With qty in micro-shares that means
// budget (minor) * MICRO < 9e15, so cap the budget at 1e9 minor units (10 million major units).
// Eh, if somebody have more than 10 million budget, go find a real advisor lah.
export const MAX_BUDGET_MINOR = 1_000_000_000;

function validate(input: BuildInput): void {
  const { budgetMinor, risk, fee, candidates } = input;
  if (!Number.isSafeInteger(budgetMinor) || budgetMinor < 0 || budgetMinor > MAX_BUDGET_MINOR) {
    throw new StockAiError('INVALID_BUDGET', `Budget must be a whole number of minor units between 0 and ${MAX_BUDGET_MINOR}.`);
  }
  if (!Number.isInteger(risk.cashBp) || risk.cashBp < 0 || risk.cashBp > 10000) {
    throw new StockAiError('INVALID_RISK', 'Cash share must be between 0 and 10000 basis points.');
  }
  if (!Number.isInteger(risk.maxPerStockBp) || risk.maxPerStockBp <= 0 || risk.maxPerStockBp > 10000) {
    throw new StockAiError('INVALID_RISK', 'Max per stock must be between 1 and 10000 basis points.');
  }
  if (fee.kind === 'pct' && (!Number.isInteger(fee.bp) || fee.bp < 0)) {
    throw new StockAiError('INVALID_FEE', 'Percentage fee must be a non-negative whole number of basis points.');
  }
  if (fee.kind === 'flat' && (!Number.isInteger(fee.minor) || fee.minor < 0)) {
    throw new StockAiError('INVALID_FEE', 'Flat fee must be a non-negative whole number of minor units.');
  }
  for (const c of candidates) {
    if (!Number.isFinite(c.price) || c.price <= 0) {
      throw new StockAiError('INVALID_PRICE', `Price for ${c.ticker} must be a positive number.`);
    }
  }
}

function feeFor(allocMinor: number, fee: FeeRule): number {
  // pct: the fee is carved out of the allocation, so (alloc - fee) buys the shares.
  return fee.kind === 'pct' ? Math.ceil((allocMinor * fee.bp) / (10000 + fee.bp)) : fee.minor;
}

export function buildPortfolio(input: BuildInput): BuildResult {
  validate(input);
  const { budgetMinor, risk, fee, candidates } = input;

  // 1. Only Buy-labelled stocks within the volatility cap get money.
  const picked = candidates.filter(
    (c) => c.label === 'buy' && (risk.maxVolAnn === null || c.vol60Ann <= risk.maxVolAnn),
  );
  if (picked.length === 0) return { lines: [], cashMinor: budgetMinor, sectorWarnings: [] };

  // 2. Keep the risk level's cash aside.
  const investable = Math.floor((budgetMinor * (10000 - risk.cashBp)) / 10000);

  // 3. Equal weights, capped per stock. Whole basis points, rounded down.
  const weightBp = Math.min(Math.floor(10000 / picked.length), risk.maxPerStockBp);

  const lines: PortfolioLine[] = [];
  for (const c of picked) {
    // 4. Allocation for this stock.
    const alloc = Math.floor((investable * weightBp) / 10000);
    // 5. Fee.
    const feeMinor = feeFor(alloc, fee);
    if (alloc - feeMinor <= 0) continue; // cannot even pay the fee, skip

    // 6. Shares we can afford after the fee, rounded DOWN (rounding up breaks the budget).
    const unitMinor = c.price * 100; // price of one whole share in minor units
    let qtyMicro = Math.floor(((alloc - feeMinor) * MICRO) / unitMinor);
    if (qtyMicro <= 0) continue;

    // 7. Float maths can overshoot by a hair, so recompute the cost and trim until it fits.
    let costMinor = Math.ceil((qtyMicro * unitMinor) / MICRO);
    while (costMinor + feeMinor > alloc && qtyMicro > 0) {
      const excess = costMinor + feeMinor - alloc;
      qtyMicro -= Math.max(1, Math.ceil((excess * MICRO) / unitMinor));
      costMinor = qtyMicro > 0 ? Math.ceil((qtyMicro * unitMinor) / MICRO) : 0;
    }
    if (qtyMicro <= 0) continue;

    lines.push({
      stockId: c.stockId,
      ticker: c.ticker,
      sector: c.sector,
      weightBp,
      qtyMicro,
      price: c.price,
      costMinor,
      feeMinor,
    });
  }

  // 8. Whatever is not spent stays as cash.
  const spent = lines.reduce((s, l) => s + l.costMinor + l.feeMinor, 0);
  const cashMinor = budgetMinor - spent;

  // 9. Sector concentration, as a share of the money actually invested.
  const sectorWarnings = computeSectorWarnings(lines.map((l) => ({ sector: l.sector, amountMinor: l.costMinor })));

  return { lines, cashMinor, sectorWarnings };
}

/** Sectors holding strictly more than SECTOR_WARN_BP of the total. Shared by suggestions and holdings (PRD story 9). */
export function computeSectorWarnings(items: { sector: string; amountMinor: number }[]): SectorWarning[] {
  const total = items.reduce((s, i) => s + i.amountMinor, 0);
  const bySector = new Map<string, number>();
  for (const i of items) bySector.set(i.sector, (bySector.get(i.sector) ?? 0) + i.amountMinor);
  const warnings: SectorWarning[] = [];
  for (const [sector, amount] of bySector) {
    if (total > 0 && amount * 10000 > SECTOR_WARN_BP * total) {
      warnings.push({ sector, shareBp: Math.floor((amount * 10000) / total) });
    }
  }
  return warnings.sort((a, b) => b.shareBp - a.shareBp);
}
