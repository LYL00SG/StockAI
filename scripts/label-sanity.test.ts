import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBars } from '../src/core/market/yahoo-mcp';
import { analyse } from './label-sanity';

const closes = (f: string) => parseBars(JSON.parse(readFileSync(`fixtures/yahoo/${f}.json`, 'utf8')).prices).map((b) => b.adjClose);

describe('analyse', () => {
  it('produces shares that sum to 1 and a positive median run on real fixture series', () => {
    const a = analyse([closes('AAPL-raw'), closes('MSFT-raw'), closes('1155.KL-raw'), closes('5347.KL-raw')]);
    expect(a.observations).toBeGreaterThan(1000);
    expect(a.share.buy + a.share.hold + a.share.sell).toBeCloseTo(1, 10);
    expect(a.medianRun).toBeGreaterThan(0);
  });

  it('a steady uptrend is all buy', () => {
    const up = Array.from({ length: 400 }, (_, i) => 100 + i * 0.5 + (i % 2 ? 0.3 : -0.3));
    expect(analyse([up]).share.buy).toBeGreaterThan(0.9);
  });
});
