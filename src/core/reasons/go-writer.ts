import 'server-only';
import OpenAI from 'openai';
import { z } from 'zod';
import type { Market } from '../types';
import type { ReasonInput, ReasonOutput, ReasonWriter } from './reason-writer';
import { mergeReasons } from './merge';

// Endpoint, model and headers confirmed by spike S1 (spikes/RESULTS.md).
const BASE_URL = 'https://opencode.ai/inference/go/openai/v1';
const MODEL = 'deepseek-v4.1-flash';
const TIMEOUT_MS = 120_000; // a 25-item call took 25-36 s in S1

const responseSchema = z.object({
  reasons: z.array(z.object({ ticker: z.string(), text: z.string().min(1).max(200) })),
});

const SYSTEM =
  'You write one-sentence reasons for a stock label, for a casual trader with no finance background. ' +
  'Use ONLY the facts provided. Do not quote raw numbers such as prices, averages or RSI values; ' +
  'a rounded percentage like "up 8% over 3 months" is fine. No jargon, no advice words like "guaranteed". ' +
  'Say what the label means in plain words, at most 160 characters. ' +
  'Reply with ONLY JSON, no code fences: {"reasons":[{"ticker":"...","text":"..."}]} with one entry per input ticker.';

/** Strict JSON from an LLM that may wrap it in code fences. */
export function parseReasons(raw: string): Map<string, string> {
  const cleaned = raw.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  const parsed = responseSchema.safeParse(JSON.parse(cleaned));
  if (!parsed.success) throw new Error('response failed schema validation');
  return new Map(parsed.data.reasons.map((r) => [r.ticker, r.text]));
}

function payload(items: ReasonInput[]): string {
  // Market numbers only: never holdings or trades.
  return JSON.stringify(
    items.map((i) => ({
      ticker: i.ticker,
      name: i.name,
      label: i.label,
      score: i.score,
      signals: {
        trend: i.signals.trend,
        momentum: i.signals.momentum,
        rsi: i.signals.rsi,
        volatility: i.signals.volatility,
      },
      facts: {
        return3MonthsPct: Math.round(i.signals.values.ret63 * 100),
        rsi14: Math.round(i.signals.values.rsi14),
        annualVolatilityPct: Math.round(i.signals.values.vol60Ann * 100),
        priceAbove50DayAverage: i.signals.values.close > i.signals.values.sma50,
        priceAbove200DayAverage: i.signals.values.close > i.signals.values.sma200,
      },
    })),
  );
}

type Complete = (system: string, user: string, sessionId: string) => Promise<string>;

function defaultComplete(apiKey: string): Complete {
  return async (system, user, sessionId) => {
    const client = new OpenAI({
      apiKey,
      baseURL: BASE_URL,
      defaultHeaders: { 'User-Agent': 'stockai/0.1.0', 'x-opencode-session': sessionId },
      timeout: TIMEOUT_MS,
      maxRetries: 0,
    });
    const res = await client.chat.completions.create({
      model: MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });
    return res.choices[0]?.message?.content ?? '';
  };
}

/** One batched call per market. Never throws: any failure yields template reasons. */
export function createGoWriter(opts: { apiKey: string; complete?: Complete }): ReasonWriter {
  const complete = opts.complete ?? defaultComplete(opts.apiKey);
  return {
    async write(market: Market, tradeDate: string, items: ReasonInput[]): Promise<ReasonOutput[]> {
      if (items.length === 0) return [];
      try {
        const raw = await complete(SYSTEM, payload(items), `ses_stockai_${market}_${tradeDate}`);
        return mergeReasons(items, parseReasons(raw));
      } catch (e) {
        console.error(`[stockai:reasons] AI call failed, using templates: ${(e as Error).message}`);
        return mergeReasons(items, null);
      }
    },
  };
}
