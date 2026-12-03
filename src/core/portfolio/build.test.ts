import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MICRO, RISK_DEFAULTS, type FeeRule, type Label } from '../types';
import { MAX_BUDGET_MINOR, buildPortfolio, type Candidate } from './build';

const cand = (over: Partial<Candidate> & { stockId: number }): Candidate => ({
  ticker: `T${over.stockId}`,
  sector: `S${over.stockId}`,
  price: 100,
  vol60Ann: 0.2,
  label: 'buy',
  ...over,
});

const noFee: FeeRule = { kind: 'pct', bp: 0 };

describe('buildPortfolio: money never goes over budget (PRD story 1)', () => {
  const candidateArb = fc.record({
    price: fc.double({ min: 0.01, max: 100_000, noNaN: true }),
    vol60Ann: fc.double({ min: 0, max: 1.5, noNaN: true }),
    label: fc.constantFrom<Label>('buy', 'buy', 'hold', 'sell'),
    sector: fc.constantFrom('Tech', 'Energy', 'Banks', 'Health'),
  });
  const feeArb = fc.oneof(
    fc.record({ kind: fc.constant('pct' as const), bp: fc.integer({ min: 0, max: 1000 }) }),
    fc.record({ kind: fc.constant('flat' as const), minor: fc.integer({ min: 0, max: 5000 }) }),
  );

  it('sum(cost + fee) + cash === budget, cash >= 0, for any input', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: MAX_BUDGET_MINOR }),
        fc.array(candidateArb, { maxLength: 30 }),
        feeArb,
        fc.constantFrom(...(['conservative', 'balanced', 'aggressive'] as const)),
        (budgetMinor, raw, fee, level) => {
          const candidates = raw.map((r, i) => cand({ stockId: i + 1, ...r }));
          const risk = RISK_DEFAULTS[level];
          const out = buildPortfolio({ budgetMinor, risk, fee, candidates });

          const spent = out.lines.reduce((s, l) => s + l.costMinor + l.feeMinor, 0);
          expect(spent + out.cashMinor).toBe(budgetMinor);
          expect(out.cashMinor).toBeGreaterThanOrEqual(0);
          expect(spent).toBeLessThanOrEqual(budgetMinor);

          for (const l of out.lines) {
            expect(Number.isInteger(l.qtyMicro)).toBe(true);
            expect(l.qtyMicro).toBeGreaterThan(0);
            expect(l.costMinor).toBeGreaterThan(0);
            expect(l.weightBp).toBeLessThanOrEqual(risk.maxPerStockBp);
            // Rounded down: the shares really cost no more than we say. The tiny tolerance is float noise only
            // (the builder multiplies as qty * (price * 100), here it is (qty * price) * 100).
            expect((l.qtyMicro * l.price * 100) / MICRO).toBeLessThanOrEqual(l.costMinor + 1e-6);
          }
        },
      ),
      { numRuns: 500 },
    );
  });

  it('is deterministic: same input gives same output', () => {
    const input = {
      budgetMinor: 123_456,
      risk: RISK_DEFAULTS.balanced,
      fee: { kind: 'pct', bp: 25 } as FeeRule,
      candidates: [cand({ stockId: 1, price: 33.3 }), cand({ stockId: 2, price: 7.77 }), cand({ stockId: 3 })],
    };
    expect(buildPortfolio(input)).toEqual(buildPortfolio(input));
  });
});

describe('buildPortfolio: rules', () => {
  it('no Buy candidates means everything stays as cash', () => {
    const out = buildPortfolio({
      budgetMinor: 100_000,
      risk: RISK_DEFAULTS.balanced,
      fee: noFee,
      candidates: [cand({ stockId: 1, label: 'hold' }), cand({ stockId: 2, label: 'sell' })],
    });
    expect(out.lines).toEqual([]);
    expect(out.cashMinor).toBe(100_000);
    expect(out.sectorWarnings).toEqual([]);
  });

  it('only Buy-labelled stocks get money', () => {
    const out = buildPortfolio({
      budgetMinor: 100_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: noFee,
      candidates: [cand({ stockId: 1 }), cand({ stockId: 2, label: 'hold' }), cand({ stockId: 3, label: 'sell' })],
    });
    expect(out.lines.map((l) => l.stockId)).toEqual([1]);
  });

  it('changing the risk level changes the weights (PRD story 5)', () => {
    const base = {
      budgetMinor: 1_000_000,
      fee: noFee,
      candidates: [1, 2, 3].map((id) => cand({ stockId: id, vol60Ann: 0.1 })),
    };
    const weights = (level: keyof typeof RISK_DEFAULTS) =>
      buildPortfolio({ ...base, risk: RISK_DEFAULTS[level] }).lines.map((l) => l.weightBp);
    expect(weights('conservative')).toEqual([1500, 1500, 1500]);
    expect(weights('balanced')).toEqual([2500, 2500, 2500]);
    expect(weights('aggressive')).toEqual([3333, 3333, 3333]);
  });

  it('keeps the risk level\'s cash aside', () => {
    const out = buildPortfolio({
      budgetMinor: 100_000,
      risk: RISK_DEFAULTS.conservative,
      fee: noFee,
      candidates: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => cand({ stockId: id })),
    });
    // conservative keeps 20% cash, so at most 80% is spent
    expect(out.cashMinor).toBeGreaterThanOrEqual(20_000);
  });

  it('volatility cap drops stocks that are too jumpy', () => {
    const out = buildPortfolio({
      budgetMinor: 100_000,
      risk: RISK_DEFAULTS.conservative, // cap 25%
      fee: noFee,
      candidates: [cand({ stockId: 1, vol60Ann: 0.2 }), cand({ stockId: 2, vol60Ann: 0.3 })],
    });
    expect(out.lines.map((l) => l.stockId)).toEqual([1]);
  });

  it('aggressive has no volatility cap', () => {
    const out = buildPortfolio({
      budgetMinor: 100_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: noFee,
      candidates: [cand({ stockId: 1, vol60Ann: 2.5 })],
    });
    expect(out.lines).toHaveLength(1);
  });

  it('quantity is fractional and rounded down (hand-checked)', () => {
    // aggressive, 1 stock: weight min(10000, 3500) = 3500 -> alloc 35.00 of 100.00 = 3500 minor
    // price 30.00 -> 35.00 / 30.00 = 1.166666 shares (micro: 1_166_666), cost ceil(3499.998) = 3500
    const out = buildPortfolio({
      budgetMinor: 10_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: noFee,
      candidates: [cand({ stockId: 1, price: 30 })],
    });
    expect(out.lines).toHaveLength(1);
    expect(out.lines[0].qtyMicro).toBe(1_166_666);
    expect(out.lines[0].costMinor).toBe(3500);
    expect(out.cashMinor).toBe(6500);
  });

  it('percentage fee is taken out of the allocation (hand-checked)', () => {
    // alloc 3500, fee 1% (100bp): ceil(3500*100/10100) = 35, so 3465 buys shares
    const out = buildPortfolio({
      budgetMinor: 10_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: { kind: 'pct', bp: 100 },
      candidates: [cand({ stockId: 1, price: 10 })],
    });
    const l = out.lines[0];
    expect(l.feeMinor).toBe(35);
    expect(l.costMinor + l.feeMinor).toBeLessThanOrEqual(3500);
    expect(out.cashMinor).toBe(10_000 - l.costMinor - l.feeMinor);
  });

  it('flat fee is charged once per line', () => {
    const out = buildPortfolio({
      budgetMinor: 100_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: { kind: 'flat', minor: 500 },
      candidates: [1, 2, 3].map((id) => cand({ stockId: id })),
    });
    expect(out.lines).toHaveLength(3);
    for (const l of out.lines) expect(l.feeMinor).toBe(500);
  });

  it('budget smaller than one fee gives no lines, all cash', () => {
    const out = buildPortfolio({
      budgetMinor: 300,
      risk: RISK_DEFAULTS.aggressive,
      fee: { kind: 'flat', minor: 500 },
      candidates: [cand({ stockId: 1 })],
    });
    expect(out.lines).toEqual([]);
    expect(out.cashMinor).toBe(300);
  });

  it('a stock too expensive to buy any share is dropped, not over-spent', () => {
    const out = buildPortfolio({
      budgetMinor: 1000, // 10.00
      risk: RISK_DEFAULTS.aggressive,
      fee: noFee,
      candidates: [cand({ stockId: 1, price: 1_000_000 })],
    });
    // 3.50 allocation buys a tiny fraction, still valid, and never over budget
    const spent = out.lines.reduce((s, l) => s + l.costMinor + l.feeMinor, 0);
    expect(spent).toBeLessThanOrEqual(1000);
    expect(out.cashMinor).toBe(1000 - spent);
  });

  it('zero budget gives zero lines', () => {
    const out = buildPortfolio({
      budgetMinor: 0,
      risk: RISK_DEFAULTS.balanced,
      fee: noFee,
      candidates: [cand({ stockId: 1 })],
    });
    expect(out.lines).toEqual([]);
    expect(out.cashMinor).toBe(0);
  });
});

describe('buildPortfolio: sector warning (PRD story 9)', () => {
  it('two stocks in one sector (50% each of the total) trigger a warning', () => {
    const out = buildPortfolio({
      budgetMinor: 1_000_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: noFee,
      candidates: [cand({ stockId: 1, sector: 'Tech' }), cand({ stockId: 2, sector: 'Tech' })],
    });
    expect(out.sectorWarnings).toHaveLength(1);
    expect(out.sectorWarnings[0].sector).toBe('Tech');
    expect(out.sectorWarnings[0].shareBp).toBeGreaterThan(4000);
  });

  it('no warning when no sector is above 40%', () => {
    const out = buildPortfolio({
      budgetMinor: 1_000_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: noFee,
      candidates: [1, 2, 3].map((id) => cand({ stockId: id })), // 3 different sectors, about 33% each
    });
    expect(out.sectorWarnings).toEqual([]);
  });

  it('exactly 40% does not warn (the rule is "above")', () => {
    // 5 stocks of equal cost: 2 in one sector = 40% of invested
    const out = buildPortfolio({
      budgetMinor: 1_000_000,
      risk: RISK_DEFAULTS.aggressive,
      fee: noFee,
      candidates: [
        cand({ stockId: 1, sector: 'A' }),
        cand({ stockId: 2, sector: 'A' }),
        cand({ stockId: 3, sector: 'B' }),
        cand({ stockId: 4, sector: 'C' }),
        cand({ stockId: 5, sector: 'D' }),
      ],
    });
    expect(out.sectorWarnings).toEqual([]);
  });
});

describe('buildPortfolio: input validation', () => {
  const ok = { risk: RISK_DEFAULTS.balanced, fee: noFee, candidates: [cand({ stockId: 1 })] };
  it('rejects a negative, fractional or over-sized budget', () => {
    for (const b of [-1, 1.5, MAX_BUDGET_MINOR + 1, Number.NaN]) {
      expect(() => buildPortfolio({ ...ok, budgetMinor: b })).toThrow(/Budget/);
    }
  });
  it('rejects a non-positive price', () => {
    expect(() => buildPortfolio({ ...ok, budgetMinor: 1000, candidates: [cand({ stockId: 1, price: 0 })] })).toThrow(/Price/);
  });
  it('rejects a negative fee', () => {
    expect(() => buildPortfolio({ ...ok, budgetMinor: 1000, fee: { kind: 'flat', minor: -1 } })).toThrow(/fee/i);
  });
});
