// Spike S1: can a plain Node script get DeepSeek V4.1 Flash answers through OpenCode Go?
// Run: npx tsx spikes/s1-go.ts   (needs OPENCODE_GO_API_KEY in .env.local; never printed)
import OpenAI from 'openai';

process.loadEnvFile('.env.local');

const apiKey = process.env.OPENCODE_GO_API_KEY;
if (!apiKey) {
  console.error('OPENCODE_GO_API_KEY is not set in .env.local');
  process.exit(1);
}

const BASE_URL = 'https://opencode.ai/inference/go/openai/v1';
const MODEL = 'deepseek-v4.1-flash';
const SESSION = 'ses_stockai_spike';

const client = new OpenAI({
  apiKey,
  baseURL: BASE_URL,
  defaultHeaders: { 'User-Agent': 'stockai/0.1.0', 'x-opencode-session': SESSION },
  timeout: 60_000,
  maxRetries: 0,
});

const TICKERS = [
  'AAPL', 'NVDA', 'GOOGL', 'MSFT', 'AMZN', 'TSLA', 'META', 'AVGO', 'LLY', 'BRK-B', 'WMT', 'JPM', 'MU',
  'V', 'AMD', 'XOM', 'JNJ', 'MA', 'ABBV', 'COST', 'PLTR', 'CVX', 'KO', 'PG', 'CSCO',
];
const LABELS = ['buy', 'hold', 'sell'] as const;

// Fake but realistic-shaped inputs: only market numbers, as in the real app.
const items = TICKERS.map((ticker, i) => {
  const label = LABELS[i % 3];
  const score = label === 'buy' ? 3 : label === 'sell' ? -3 : 0;
  return {
    ticker,
    label,
    score,
    signals: {
      trend: score > 0 ? 2 : score < 0 ? -2 : 0,
      momentum: score > 0 ? 1 : score < 0 ? -1 : 0,
      rsi: 0,
      volatility: i % 5 === 0 ? -1 : 0,
      values: { close: 100 + i, sma50: 98 + i, sma200: 95 + i, ret63: score * 0.03, rsi14: 50 + score * 5, vol60Ann: 0.2 + (i % 5) * 0.05 },
    },
  };
});

const system =
  'You write one-line plain-language reasons for stock labels. Use ONLY the numbers given. ' +
  'Reply with ONLY JSON, no code fences, no commentary: {"reasons":[{"ticker":"...","text":"..."}]}. ' +
  'One entry per input ticker; each text at most 160 characters.';

function parse(raw: string): { ticker: string; text: string }[] | null {
  const cleaned = raw.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try {
    const obj = JSON.parse(cleaned);
    if (!obj || !Array.isArray(obj.reasons)) return null;
    return obj.reasons;
  } catch {
    return null;
  }
}

async function main() {
let best = 0;
for (let attempt = 1; attempt <= 3; attempt++) {
  const t0 = Date.now();
  try {
    const res = await client.chat.completions.create({
      model: MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(items) },
      ],
    });
    const ms = Date.now() - t0;
    const content = res.choices[0]?.message?.content ?? '';
    const reasons = parse(content);
    const wanted = new Set(TICKERS);
    const valid = (reasons ?? []).filter(
      (r) => r && wanted.has(r.ticker) && typeof r.text === 'string' && r.text.length > 0 && r.text.length <= 200,
    );
    const unique = new Set(valid.map((r) => r.ticker)).size;
    best = Math.max(best, unique);
    console.log(`attempt ${attempt}: ${ms} ms, parsed=${reasons !== null}, valid=${unique}/${TICKERS.length}`);
    if (unique === TICKERS.length) {
      console.log('sample:', JSON.stringify(valid.slice(0, 3)));
      console.log(`valid=${unique}/${TICKERS.length}  => S1=go`);
      return; // not process.exit(): on Windows it trips a libuv assertion with open handles
    }
    if (reasons === null) console.log('unparseable start of reply:', content.slice(0, 120).replace(/\s+/g, ' '));
  } catch (err) {
    const e = err as { status?: number; message?: string; error?: unknown };
    console.log(`attempt ${attempt}: ${Date.now() - t0} ms, ERROR status=${e.status ?? 'n/a'} message=${e.message}`);
    if (e.status === 401 || e.status === 403 || e.status === 404) break; // blocked: retries won't help
  }
}
console.log(`valid=${best}/${TICKERS.length}  => S1=template`);
process.exitCode = 2;
}

main();
