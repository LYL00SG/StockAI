import { describe, expect, it, vi } from 'vitest';
import type { Label, SignalBreakdown } from '../types';
import { createGoWriter, parseReasons } from './go-writer';
import { getReasonWriter, templateWriter } from './index';
import type { ReasonInput } from './reason-writer';
import { templateReason } from './template';

function input(ticker: string, label: Label, over: Partial<SignalBreakdown> = {}, ret63 = 0.08): ReasonInput {
  return {
    ticker,
    name: ticker,
    label,
    score: 0,
    signals: {
      trend: 2,
      momentum: 1,
      rsi: 0,
      volatility: 0,
      values: { close: 110, sma50: 105, sma200: 100, ret63, rsi14: 55, vol60Ann: 0.2 },
      ...over,
    },
  };
}

describe('templateReason', () => {
  it('uses the two strongest signals, in plain words', () => {
    const t = templateReason(input('AAA', 'buy'));
    expect(t).toBe('Buy: the price is above its 50- and 200-day averages and it is up 8% over 3 months.');
  });
  it('is never empty, even with no signals', () => {
    const t = templateReason(input('AAA', 'hold', { trend: 0, momentum: 0 }));
    expect(t).toBe('Hold: no strong signal either way right now.');
  });
  it('is deterministic', () => {
    expect(templateReason(input('AAA', 'sell'))).toBe(templateReason(input('AAA', 'sell')));
  });
});

describe('parseReasons', () => {
  it('strips code fences', () => {
    const m = parseReasons('```json\n{"reasons":[{"ticker":"A","text":"ok"}]}\n```');
    expect(m.get('A')).toBe('ok');
  });
  it('rejects over-long text', () => {
    expect(() => parseReasons(JSON.stringify({ reasons: [{ ticker: 'A', text: 'x'.repeat(201) }] }))).toThrow();
  });
});

describe('createGoWriter', () => {
  const items = [input('A', 'buy'), input('B', 'sell'), input('C', 'hold')];

  it('uses AI text and falls back to templates per missing item', async () => {
    const complete = vi.fn().mockResolvedValue(JSON.stringify({ reasons: [{ ticker: 'A', text: 'AI says A' }, { ticker: 'C', text: 'AI says C' }] }));
    const out = await createGoWriter({ apiKey: 'k', complete }).write('US', '2026-12-02', items);
    expect(out.map((o) => [o.ticker, o.source])).toEqual([['A', 'ai'], ['B', 'template'], ['C', 'ai']]);
    expect(out[1].text).toBe(templateReason(items[1]));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][2]).toBe('ses_stockai_US_2026-12-02');
  });

  it('returns all templates when the call throws', async () => {
    const complete = vi.fn().mockRejectedValue(new Error('boom'));
    const out = await createGoWriter({ apiKey: 'k', complete }).write('MY', '2026-12-03', items);
    expect(out).toHaveLength(3);
    expect(out.every((o) => o.source === 'template' && o.text.length > 0)).toBe(true);
  });

  it('returns all templates on unparseable output', async () => {
    const complete = vi.fn().mockResolvedValue('Sorry, I cannot do that.');
    const out = await createGoWriter({ apiKey: 'k', complete }).write('US', '2026-12-02', items);
    expect(out.every((o) => o.source === 'template')).toBe(true);
  });

  it('never sends holdings or trades: payload has only market facts', async () => {
    const complete = vi.fn().mockResolvedValue('{"reasons":[]}');
    await createGoWriter({ apiKey: 'k', complete }).write('US', '2026-12-02', items);
    const sent = complete.mock.calls[0][1] as string;
    expect(sent).not.toMatch(/holding|trade|budget|portfolio/i);
  });

  it('output length always equals input length', async () => {
    const complete = vi.fn().mockResolvedValue(JSON.stringify({ reasons: [{ ticker: 'ZZZ', text: 'stray' }] }));
    const out = await createGoWriter({ apiKey: 'k', complete }).write('US', '2026-12-02', items);
    expect(out).toHaveLength(items.length);
  });
});

describe('getReasonWriter', () => {
  it('is template-only when AI is disabled or the key is missing', async () => {
    vi.stubEnv('STOCKAI_AI_ENABLED', 'false');
    vi.stubEnv('OPENCODE_GO_API_KEY', 'k');
    expect(await getReasonWriter()).toBe(templateWriter);
    vi.stubEnv('STOCKAI_AI_ENABLED', 'true');
    vi.stubEnv('OPENCODE_GO_API_KEY', '');
    expect(await getReasonWriter()).toBe(templateWriter);
    vi.unstubAllEnvs();
  });
});
