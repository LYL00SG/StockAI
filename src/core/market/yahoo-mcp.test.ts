import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBars, unwrapResult } from './yahoo-mcp';

const fixture = (name: string) => JSON.parse(readFileSync(`fixtures/yahoo/${name}.json`, 'utf8'));

describe('parseBars (real fixtures)', () => {
  it('maps raw + adjusted close from one raw-price response', () => {
    const raw = fixture('AAPL-raw');
    const bars = parseBars(raw.prices);
    expect(bars).toHaveLength(raw.prices.length);
    expect(bars[0]).toEqual({
      date: '2021-12-03',
      open: 164.02000427246094,
      high: 164.9600067138672,
      low: 159.72000122070312,
      close: 161.83999633789062,
      adjClose: 157.96441650390625,
      volume: 118023100,
    });
  });

  it('matches the adjusted-series close on every date', () => {
    const bars = parseBars(fixture('AAPL-raw').prices);
    const adj = fixture('AAPL-adj').prices as { Date: string; Close: number }[];
    const byDate = new Map(bars.map((b) => [b.date, b.adjClose]));
    for (const r of adj) expect(Math.abs(byDate.get(r.Date)! - r.Close)).toBeLessThan(1e-3);
  });

  it('parses Bursa tickers and indexes', () => {
    for (const f of ['1155.KL-raw', '_KLSE-raw', '_GSPC-raw']) {
      const bars = parseBars(fixture(f).prices);
      expect(bars.length).toBeGreaterThan(750);
      expect(bars.every((b) => b.close > 0)).toBe(true);
    }
  });
});

describe('parseBars (edge cases)', () => {
  it('sorts, dedupes by date, and drops records with no close', () => {
    const bars = parseBars([
      { Date: '2026-01-02', Close: 2, 'Adj Close': 2 },
      { Date: '2026-01-01', Close: 1, 'Adj Close': 1 },
      { Date: '2026-01-02', Close: 3, 'Adj Close': 3 },
      { Date: '2026-01-03', Close: null },
    ]);
    expect(bars.map((b) => [b.date, b.close])).toEqual([
      ['2026-01-01', 1],
      ['2026-01-02', 3],
    ]);
  });

  it('falls back to close when open/high/low/adj are missing', () => {
    const [b] = parseBars([{ Date: '2026-01-01', Close: 5 }]);
    expect(b).toMatchObject({ open: 5, high: 5, low: 5, adjClose: 5, volume: 0 });
  });

  it('throws on a response without prices', () => {
    expect(() => parseBars(undefined)).toThrow(/prices/);
  });
});

describe('unwrapResult', () => {
  it('prefers structuredContent', () => {
    expect(unwrapResult({ structuredContent: { a: 1 }, content: [{ type: 'text', text: '{"a":2}' }] })).toEqual({ a: 1 });
  });
  it('falls back to JSON text', () => {
    expect(unwrapResult({ content: [{ type: 'text', text: '{"a":2}' }] })).toEqual({ a: 2 });
  });
  it('throws the tool error code and message', () => {
    expect(() =>
      unwrapResult({ isError: true, structuredContent: { error: { code: 'NO_DATA', message: 'nothing' } } }),
    ).toThrow(/NO_DATA: nothing/);
  });
});
