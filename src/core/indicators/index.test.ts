import { describe, expect, it } from 'vitest';
import { annualisedVol, returnOver, rsi, sma } from './index';

describe('sma', () => {
  it('averages the last n values', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toBe(4);
  });
  it('equals the constant for a constant series', () => {
    expect(sma(Array(60).fill(7), 50)).toBe(7);
  });
  it('is null with too little history', () => {
    expect(sma([1, 2], 3)).toBeNull();
  });
});

describe('rsi', () => {
  it('is 100 for a strictly rising series', () => {
    expect(rsi(Array.from({ length: 30 }, (_, i) => 100 + i), 14)).toBe(100);
  });
  it('is 0 for a strictly falling series', () => {
    expect(rsi(Array.from({ length: 30 }, (_, i) => 200 - i), 14)).toBeCloseTo(0, 10);
  });
  it('is 50 for a flat series', () => {
    expect(rsi(Array(30).fill(10), 14)).toBe(50);
  });
  it('matches a hand-computed seed value (no smoothing steps)', () => {
    // 14 changes: 7 x +1 and 7 x -1 => avgGain = avgLoss => RSI 50
    const v = [100];
    for (let i = 0; i < 14; i++) v.push(v[v.length - 1] + (i % 2 === 0 ? 1 : -1));
    expect(rsi(v, 14)).toBeCloseTo(50, 10);
  });
  it('is null with too little history', () => {
    expect(rsi([1, 2, 3], 14)).toBeNull();
  });
});

describe('returnOver', () => {
  it('computes the n-step return', () => {
    expect(returnOver([100, 105, 110], 2)).toBeCloseTo(0.1, 10);
  });
  it('is null with too little history', () => {
    expect(returnOver([100, 105], 2)).toBeNull();
  });
});

describe('annualisedVol', () => {
  it('is 0 for a constant series', () => {
    expect(annualisedVol(Array(70).fill(50), 60)).toBe(0);
  });
  it('is 0 for constant growth (identical log returns)', () => {
    const v = Array.from({ length: 70 }, (_, i) => 100 * 1.01 ** i);
    expect(annualisedVol(v, 60)!).toBeCloseTo(0, 10);
  });
  it('matches a hand-computed alternating series', () => {
    // returns alternate +r / -r => log-returns +a / -a, mean 0, sample var = n/(n-1) * a^2
    const a = Math.log(1.02);
    const v = [100];
    for (let i = 0; i < 60; i++) v.push(v[v.length - 1] * Math.exp(i % 2 === 0 ? a : -a));
    const expected = Math.sqrt((60 / 59) * a * a) * Math.sqrt(252);
    expect(annualisedVol(v, 60)!).toBeCloseTo(expected, 8);
  });
  it('is null with too little history', () => {
    expect(annualisedVol([1, 2, 3], 60)).toBeNull();
  });
});
