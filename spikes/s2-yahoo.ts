// Spike S2: does mcp-yahoo-finance 0.2.0 give us what we need? (PRD R3, O3)
// Run: npx tsx spikes/s2-yahoo.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';

const SERVER_VERSION = '0.2.0';
const SYMBOLS = ['AAPL', 'MSFT', '1155.KL', '5347.KL', '^GSPC', '^KLSE'];
const MIN_BARS = 750; // about 3 years of daily bars
const OUT_DIR = join(process.cwd(), 'fixtures', 'yahoo');

const fileSafe = (s: string) => s.replace(/\^/g, '_');

type Json = { [key: string]: unknown };
type ToolResult = { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] };
type SummaryRow = {
  symbol: string;
  tag: string;
  error?: unknown;
  bars?: number;
  first?: unknown;
  last?: unknown;
  keys?: string[];
  sample?: unknown;
};

// Result body: structuredContent first, else JSON.parse(content[0].text)
function body(res: ToolResult): Json | null {
  if (res.structuredContent) return res.structuredContent as Json;
  const text = res.content?.find((c) => c.type === 'text')?.text;
  return text ? (JSON.parse(text) as Json) : null;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name, arguments: args }, { timeout: 120_000 })) as ToolResult;
  const data = body(res);
  if (res.isError) {
    return { ok: false as const, data, error: data?.error ?? { message: 'unknown error' } };
  }
  return { ok: true as const, data };
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  const transport = new StdioClientTransport({
    command: 'uvx',
    args: ['--from', `mcp-yahoo-finance==${SERVER_VERSION}`, 'mcp-yahoo-finance'],
    env: { ...getDefaultEnvironment() },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (d) => console.error('[server stderr]', String(d).trimEnd()));

  const client = new Client({ name: 'stockai-spike-s2', version: '0.1.0' });
  console.log('Connecting (first run downloads pandas + yfinance, can take a while)...');
  await client.connect(transport, { timeout: 120_000 });
  console.log('Connected.\n');

  const tools = await client.listTools();
  console.log('Tools:', tools.tools.map((t) => t.name).join(', '), '\n');

  const summary: SummaryRow[] = [];

  try {
    for (const symbol of SYMBOLS) {
      for (const adjusted of [true, false]) {
        const tag = adjusted ? 'adj' : 'raw';
        const r = await call(client, 'get_historical_stock_prices', {
          symbol,
          period: '5y',
          interval: '1d',
          adjusted,
        });
        if (!r.ok) {
          console.log(`${symbol} ${tag}: ERROR`, JSON.stringify(r.error));
          summary.push({ symbol, tag, error: r.error });
          continue;
        }
        const prices = (r.data?.prices as Json[] | undefined) ?? [];
        writeFileSync(
          join(OUT_DIR, `${fileSafe(symbol)}-${tag}.json`),
          JSON.stringify(r.data, null, 2),
        );
        const first = prices[0];
        const last = prices[prices.length - 1];
        const keys = first ? Object.keys(first) : [];
        console.log(
          `${symbol} ${tag}: bars=${prices.length} first=${first?.Date ?? first?.date} last=${last?.Date ?? last?.date}`,
        );
        console.log(`   keys=${keys.join(',')}`);
        summary.push({
          symbol,
          tag,
          bars: prices.length,
          first: first?.Date ?? first?.date,
          last: last?.Date ?? last?.date,
          keys,
          sample: first,
        });
        await new Promise((r) => setTimeout(r, 250)); // be gentle: Yahoo rate-limits heavy use
      }
    }

    // Sector check for a .KL ticker (PRD O3). Plan says no sector, spike confirms.
    const quote = await call(client, 'get_rich_quote', { symbol: '1155.KL' });
    writeFileSync(join(OUT_DIR, '1155.KL-quote.json'), JSON.stringify(quote.data, null, 2));
    console.log('\nget_rich_quote 1155.KL ok=', quote.ok);
    console.log('   keys=', quote.ok ? Object.keys(quote.data ?? {}).join(',') : JSON.stringify(quote.error));
    const hasSector = quote.ok && JSON.stringify(quote.data).toLowerCase().includes('sector');
    console.log('   sector present in quote?', hasSector);

    // Decision rule: .KL tickers + both indexes need >= MIN_BARS
    const need = ['1155.KL', '5347.KL', '^GSPC', '^KLSE'];
    const short = need.filter((s) =>
      summary.some((x) => x.symbol === s && (x.error || (x.bars ?? 0) < MIN_BARS)),
    );
    console.log(
      short.length === 0
        ? `\nS2 RESULT: adopt ${SERVER_VERSION} (all >= ${MIN_BARS} bars)`
        : `\nS2 RESULT: history short or failing for ${short.join(', ')}. Try yfmcp fallback.`,
    );
    writeFileSync(join(OUT_DIR, '_summary.json'), JSON.stringify(summary, null, 2));
  } finally {
    await client.close(); // always close, otherwise the uvx child process keeps running
  }
}

main().catch((e) => {
  console.error('S2 failed:', e);
  process.exit(1);
});
