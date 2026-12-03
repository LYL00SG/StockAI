import { describe, expect, it } from 'vitest';
import { computeLabel } from './score';

const series = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
// Mild noise keeps RSI/vol realistic without changing the trend direction.
const wobble = (i: number) => (i % 2 === 0 ? 0.3 : -0.3);

const uptrend = series(260, (i) => 100 + i * 0.5 + wobble(i));
const downtrend = series(260, (i) => 300 - i * 0.5 + wobble(i));

describe('computeLabel', () => {
  it('returns null with fewer than 210 bars', () => {
    expect(computeLabel(uptrend.slice(0, 209), null)).toBeNull();
  });

  it('labels a steady uptrend buy', () => {
    const r = computeLabel(uptrend, null)!;
    expect(r.signals.trend).toBe(2);
    expect(r.label).toBe('buy');
  });

  it('labels a steady downtrend sell', () => {
    const r = computeLabel(downtrend, null)!;
    expect(r.signals.trend).toBe(-2);
    expect(r.label).toBe('sell');
  });

  it('is deterministic', () => {
    expect(computeLabel(uptrend, 'hold')).toEqual(computeLabel(uptrend, 'hold'));
  });

  it('exposes the numbers behind each signal', () => {
    const r = computeLabel(uptrend, null)!;
    expect(r.signals.values.close).toBe(uptrend[uptrend.length - 1]);
    expect(r.signals.values.sma50).toBeGreaterThan(r.signals.values.sma200);
  });

  describe('hysteresis', () => {
    // Families of "decline then rebound" and "rally then pullback" series; scan them for a wanted score.
    const family = () => {
      const out: number[][] = [];
      for (let d = 10; d <= 130; d += 10)
        for (let u = -80; u <= 80; u += 5) {
          out.push([...series(200, (i) => 200 - (d * i) / 200 + wobble(i)), ...series(60, (i) => 200 - d + (u * (i + 1)) / 60 + wobble(i))]);
          out.push([...series(200, (i) => 100 + (d * i) / 200 + wobble(i)), ...series(60, (i) => 100 + d + (u * (i + 1)) / 60 + wobble(i))]);
        }
      return out;
    };
    const find = (score: number) => {
      const hit = family().find((v) => computeLabel(v, null)?.score === score);
      expect(hit, `no series with score ${score}`).toBeDefined();
      return hit!;
    };

    it('score 1: fresh is hold, previous buy stays buy', () => {
      const v = find(1);
      expect(computeLabel(v, null)!.label).toBe('hold');
      expect(computeLabel(v, 'buy')!.label).toBe('buy');
      expect(computeLabel(v, 'sell')!.label).toBe('hold');
    });

    it('score 0: a previous buy drops to hold', () => {
      const v = find(0);
      expect(computeLabel(v, 'buy')!.label).toBe('hold');
      expect(computeLabel(v, 'sell')!.label).toBe('hold');
    });

    it('score -1: fresh is hold, previous sell stays sell', () => {
      const v = find(-1);
      expect(computeLabel(v, null)!.label).toBe('hold');
      expect(computeLabel(v, 'sell')!.label).toBe('sell');
      expect(computeLabel(v, 'buy')!.label).toBe('hold');
    });
  });
});
