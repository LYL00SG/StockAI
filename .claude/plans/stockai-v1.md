# Feature: StockAI v1 (two engineers, two parallel tracks)

The following plan should be complete, but its important that you validate documentation and codebase patterns and task sanity before you start implementing.

Pay special attention to naming of existing utils types and models. Import from the right files etc.

> **Time budget:** a few hours, with two engineers, each driving a Claude Code agent.
> - **Phase 0 (about 45 minutes, on `main`):**
>   - Engineer A builds the foundation.
>   - Engineer B runs spikes S1 and S2, in parallel and in separate folders.
> - **Phases 1A and 1B (about 2–2.5 hours, in parallel):** each engineer works on their own track branch.
> - **Phase 2 (about 30 minutes, together):** merge and validate.
>
> **Each engineer owns specific paths (see "File ownership").** Never edit a path the other track owns. Contract files are **frozen** once Phase 0 merges. If a contract has to change, message the other engineer and change it on `main` first.

## Prerequisites (before Phase 0)

- **Shared repo:** `origin` is `https://github.com/LYL00SG/StockAI.git`.
  - `main` must contain `PRD.md`, `ARCHITECTURE.md` and this plan, **pushed**, before either engineer starts.
  - Both engineers clone it.
- **Toolchain on both machines:**
  - Node ≥ 22 (24.x matches the reference machine), npm, `uv`/`uvx` and git.
  - Check with `node -v && uv --version && git --version`.
- **Shell:** commands in this plan use bash syntax: `VAR=x cmd`, `cp -r`, `rm -rf`. **On Windows, run them in Git Bash, not PowerShell.**
- **Go key owner:** the OpenCode terms forbid making the key available to third parties.
  - **Only the key owner** puts `OPENCODE_GO_API_KEY` in their own `.env.local`, enables **Regions: Global**, and runs S1 and any test of the AI path.
  - The other engineer runs with `STOCKAI_AI_ENABLED=false`, which gives template reasons.
  - **Assign S1 (0B.1) to whichever engineer owns the key.**

## Feature Description

StockAI is a single-user web app that runs locally and helps a casual trader decide. It works over a short list of stocks: 25 large-cap US names and the 30 FBM KLCI names.

- **Labels:** each stock gets a reproducible buy/hold/sell label from fixed rules, plus a one-line reason written by DeepSeek V4.1 Flash through OpenCode Go. If the AI is unavailable, a fixed-text reason is used instead.
- **Suggested portfolio:** built from a budget, a risk level and a market, and never over the budget.
- **Journal:** records the trades you actually made, marks each recommendation followed, went against or ignored, and shows the "what if" return over 20 trading days.
- **Prices:** come from the `mcp-yahoo-finance` MCP server.
- **StockAI's own MCP server:** lets OpenCode or Claude ask about your data and log trades.

Intent: [PRD.md](../../PRD.md), signed off. Decisions: [ARCHITECTURE.md](../../ARCHITECTURE.md). Both are inherited and not reopened here.

## User Story

As a casual trader with a set budget,
I want a short list of stocks, each with one label and a plain reason, plus a portfolio that fits my budget,
So that I act instead of freezing, and can later see whether following the advice paid off.

## Problem Statement

A busy trading screen leaves the user unable to decide, so they miss good trades (PRD §1).

## Solution Statement

The app is one Next.js 16 app bound to `127.0.0.1`. All logic sits in a framework-free `src/core` module, which both the Next.js routes and a stdio MCP server use. It stores data in SQLite (Drizzle + better-sqlite3, WAL mode).

When the app opens, it runs one locked refresh:
1. Spawn `mcp-yahoo-finance` and fetch the bars it doesn't have yet.
2. Compute labels from each market's last *completed* bar.
3. Record label changes and update recommendation statuses.
4. Make one batched DeepSeek call per market for today's reasons, falling back to fixed text.

## Out of Scope / Non-Goals

- Not included:
  - weekly summary, rebalancing, monthly contributions, in-app chat, hosting, multiple users or login
  - news, teaching content, background or scheduled jobs, real-time data, FX conversion, mixed-market portfolios (PRD §9)
- Not included: a full threshold sweep for S3. Only a sanity check runs in this build (user decision 2026-12-03).
- Not included: an AI-written *portfolio* explanation. The portfolio summary is built from a template in v1 (see Open Questions).
- Not included: adding a brand-new ticker from the UI. Settings can only toggle seeded stocks on or off the list.
- Not changing: anything in PRD.md or ARCHITECTURE.md.

## Feature Metadata

**Feature Type**: New Capability (greenfield)
**Estimated Complexity**: High (for a few-hour, two-person build)
**Primary Systems Affected**:
- `src/core`: domain logic and the database
- `src/app`: Next.js UI and API routes
- `src/mcp`: StockAI's own MCP server
- `scripts`: one-off scripts
- `spikes`: spike scripts

**Dependencies:**
- Next 16.5.0, drizzle-orm 0.45.4, drizzle-kit 0.31.11, better-sqlite3 13.2.0
- @modelcontextprotocol/client 2.4.0, @modelcontextprotocol/server 2.4.0
- zod 4.6.7, openai 7.69.0, lightweight-charts (latest 5.x)
- vitest 5.1.2, fast-check 4.11.0, tsx 4.23.15
- the Python tool `mcp-yahoo-finance` 0.2.0, run via `uvx`

**Local toolchain, already verified:** Node v24.16.0, npm 12.2.3, uv/uvx 0.11.26, Python 3.11.4, git 2.56. OpenCode CLI is **not installed**, so MCP registration below uses Claude Code.

## Related Work

**Implements**: PRD.md v1 (all stories 1–10) · **Epic**: [ARCHITECTURE.md](../../ARCHITECTURE.md)

**Back-references**: none (first plan).

**Forward-references**: (none yet)

---

## CONTEXT REFERENCES

### Relevant Codebase Files IMPORTANT: YOU MUST READ THESE FILES BEFORE IMPLEMENTING!

The repo is greenfield. Read these first:
- `PRD.md`:
  - §4: stories with "Done when"
  - §5: product rules, risk-level table, journal rules
  - §7: metric definitions
- `ARCHITECTURE.md`:
  - "Key decisions": stack, data model, boundaries
  - "Spikes & experiments": decision rules
- This plan's "Contracts" section: the frozen types and signatures both tracks code against.

### New Files to Create (by owner)

See "File ownership" below. Every file in this plan has exactly one owner.

### Relevant Documentation YOU SHOULD READ THESE BEFORE IMPLEMENTING!

- **Next.js CLI flags:** [create-next-app](https://nextjs.org/docs/app/api-reference/cli/create-next-app#reference), [`next dev`](https://nextjs.org/docs/app/api-reference/cli/next#next-dev-options) and [`next start`](https://nextjs.org/docs/app/api-reference/cli/next#next-start-options).
  - Why: the scaffold flags, and `-H 127.0.0.1`. The default host is 0.0.0.0, which listens on all interfaces.
- **Next.js server-only modules:** [Preventing environment poisoning](https://nextjs.org/docs/app/getting-started/server-and-client-components#preventing-environment-poisoning).
  - Why: `import 'server-only'` in DB and secret modules.
- **Next.js caching:** [Cache Components / predictable values](https://nextjs.org/docs/app/getting-started/caching#predictable-values).
  - Why: we scaffold with `--no-cache-components`. With it on, synchronous SQLite reads get prerendered at build time.
- **Drizzle:** [config](https://orm.drizzle.team/docs/drizzle-config-file), [SQLite column types](https://orm.drizzle.team/docs/column-types/sqlite) and [indexes and constraints](https://orm.drizzle.team/docs/indexes-constraints).
  - **The site now documents the 1.0 RC.** We pin 0.45.4. The third argument of `sqliteTable` must return an **array**.
- **better-sqlite3:** [performance / WAL](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/performance.md).
- **MCP TypeScript SDK v2:** [README](https://github.com/modelcontextprotocol/typescript-sdk#readme), [first client](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/get-started/first-client.md) and [stdio server](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/serving/stdio.md).
- **mcp-yahoo-finance:** [source](https://github.com/maxscheijen/mcp-yahoo-finance), tool list below.
  - **Pin `0.2.0`**: the README warns that tool names may change.
- **OpenCode Go:** [base URLs](https://opencode.ai/docs/console/harnesses#base-urls) and [where you can use it / required headers](https://opencode.ai/docs/go#where-can-i-use-it).
- **uv:** [requesting specific tool versions](https://docs.astral.sh/uv/guides/tools/#requesting-specific-versions).
- **Vitest:** [CLI `vitest run`](https://vitest.dev/guide/cli#vitest-run).

### External API facts (researched 2026-12-03, from source)

**mcp-yahoo-finance 0.2.0** (stdio):
- **`get_historical_stock_prices`**
  - Arguments: `{symbol, period, interval, adjusted}`.
    - `period` is one of `1d|5d|1mo|3mo|6mo|1y|2y|5y|10y|ytd|max`.
    - `interval` is one of `1d|5d|1wk|1mo|3mo`.
    - `adjusted` defaults to true.
  - **There is no date-range argument.**
  - Returns `{symbol, period, interval, adjusted, prices:[...]}`.
  - Record keys are **unconfirmed**. They're expected to be `Date`, `Open`, `High`, `Low`, `Close`, `Volume`, `Dividends`, `Stock Splits`. Spike S2 records the real keys.
- **`get_rich_quote`** returns price, change, `currency`, `exchange` and `marketStatus`. It has **no sector**. We take sectors from the seed lists.
- **Errors** come back as `isError: true` with `{error:{code: INVALID_ARGUMENT|NO_DATA|UPSTREAM_ERROR|UPSTREAM_TIMEOUT|UNKNOWN_TOOL, message}}`.
- **Result body:** read `structuredContent`; if it's missing, fall back to `JSON.parse(content[0].text)`.
- **Spawn command:** `uvx` with args `['--from','mcp-yahoo-finance==0.2.0','mcp-yahoo-finance']`. The first run downloads pandas and yfinance, so allow a **120 s** connect timeout.

**OpenCode Go:**
- Base URL: `baseURL: 'https://opencode.ai/inference/go/openai/v1'`.
- Model: `deepseek-v4.1-flash`.
- Required headers:
  - `Authorization: Bearer <key>`, which the openai SDK sends from `apiKey`
  - `User-Agent: stockai/0.1.0`, a custom name; generic SDK names are disallowed
  - `x-opencode-session: <stable id>`, for example `ses_stockai_<market>_<tradeDate>`. Whether any string is accepted is **unconfirmed**, and S1 tests it.
- openai@7.69.0 applies `defaultHeaders` *after* its own User-Agent, so ours wins.
- **User action needed before S1:** in the OpenCode console, enable **Settings › Privacy › Regions: Global**. DeepSeek V4.1 Flash is blocked until this is on.
- Reasoning arrives in a non-standard `reasoning_content` field. Ignore it and read `choices[0].message.content`.

### Seed data (researched 2026-12-03)

**US: the 25 largest S&P 500 companies.** Market is `US`, currency USD.

| Ticker | Name | Sector |
|---|---|---|
| AAPL | Apple | Information Technology |
| NVDA | NVIDIA | Information Technology |
| GOOGL | Alphabet | Communication Services |
| MSFT | Microsoft | Information Technology |
| AMZN | Amazon | Consumer Discretionary |
| TSLA | Tesla | Consumer Discretionary |
| META | Meta Platforms | Communication Services |
| AVGO | Broadcom | Information Technology |
| LLY | Eli Lilly | Health Care |
| BRK-B | Berkshire Hathaway | Financials |
| WMT | Walmart | Consumer Staples |
| JPM | JPMorgan Chase | Financials |
| MU | Micron Technology | Information Technology |
| V | Visa | Financials |
| AMD | Advanced Micro Devices | Information Technology |
| XOM | ExxonMobil | Energy |
| JNJ | Johnson & Johnson | Health Care |
| MA | Mastercard | Financials |
| ABBV | AbbVie | Health Care |
| COST | Costco | Consumer Staples |
| PLTR | Palantir | Information Technology |
| CVX | Chevron | Energy |
| KO | Coca-Cola | Consumer Staples |
| PG | Procter & Gamble | Consumer Staples |
| CSCO | Cisco | Information Technology |

**Bursa: the 30 FBM KLCI constituents.** Market is `MY`, currency MYR.

| Ticker | Name | Sector |
|---|---|---|
| 5326.KL | 99 Speed Mart | Consumer Products & Services |
| 1015.KL | AMMB Holdings | Financial Services |
| 6888.KL | Axiata Group | Telecommunications & Media |
| 6947.KL | CelcomDigi | Telecommunications & Media |
| 1023.KL | CIMB Group | Financial Services |
| 5398.KL | Gamuda | Construction |
| 5819.KL | Hong Leong Bank | Financial Services |
| 5225.KL | IHH Healthcare | Health Care |
| 1961.KL | IOI Corporation | Plantation |
| 5249.KL | IOI Properties | Property |
| 2445.KL | Kuala Lumpur Kepong | Plantation |
| 1155.KL | Maybank | Financial Services |
| 6012.KL | Maxis | Telecommunications & Media |
| 3816.KL | MISC | Transportation & Logistics |
| 5296.KL | MR D.I.Y. | Consumer Products & Services |
| 4707.KL | Nestlé Malaysia | Consumer Products & Services |
| 5183.KL | PETRONAS Chemicals | Industrial Products & Services |
| 5681.KL | PETRONAS Dagangan | Consumer Products & Services |
| 6033.KL | PETRONAS Gas | Utilities |
| 4065.KL | PPB Group | Consumer Products & Services |
| 8869.KL | Press Metal | Industrial Products & Services |
| 1295.KL | Public Bank | Financial Services |
| 1066.KL | RHB Bank | Financial Services |
| 5285.KL | SD Guthrie | Plantation |
| 5211.KL | Sunway | Industrial Products & Services |
| 5555.KL | Sunway Healthcare | Health Care |
| 4863.KL | Telekom Malaysia | Telecommunications & Media |
| 5347.KL | Tenaga Nasional | Utilities |
| 4677.KL | YTL Corporation | Utilities |
| 6742.KL | YTL Power | Utilities |

**Indexes:** `^GSPC` (S&P 500, US) and `^KLSE` (FBM KLCI, MY). Both are marked `isIndex: true` and `onList: false`.

> **Stale on 2026-12-21:** the KLCI expands to 50 stocks that day. The December review results are due 3 Dec 2026, after the market close. Re-seed then; it's a later task and not part of this build.

### Patterns to Follow

There's no existing code, so these conventions are set here:
- **Naming:**
  - files: `kebab-case.ts`
  - types: `PascalCase`
  - functions and variables: `camelCase`
  - DB tables: `snake_case`, plural
  - market codes: `'US' | 'MY'`
- **Imports:** inside `src/core/**` and `src/mcp/**`, use **relative imports only**, never `@/`, so `tsx` runs the MCP server without needing path aliases. `src/app/**` may use `@/`.
- **Purity:**
  - `src/core/indicators`, `src/core/labels`, `src/core/portfolio/build.ts` and `src/core/metrics/compute.ts` are **pure functions** with no database and no I/O. They take plain arrays and objects.
  - Database access lives in `src/core/db/**` and in the `*-repo.ts` files.
- **Money:**
  - Amounts (budget, cost, fee, cash) are **integers in minor units** (cents or sen).
  - Share quantities are **integer micro-shares** (1 share = 1_000_000), always rounded **down**.
  - Market prices are `number` (float) and are converted at the boundary with `Math.floor`.
- **Dates:**
  - Trade dates are `YYYY-MM-DD` strings in the market's local timezone (`America/New_York` or `Asia/Kuala_Lumpur`).
  - Timestamps are ISO strings in UTC.
- **Errors:**
  - Core functions throw `StockAiError(code, message)`, defined in `src/core/errors.ts`.
  - Routes map it to JSON `{error:{code,message}}` with status 400 or 502.
  - The UI never shows a raw stack trace.
- **Logging:**
  - Use `console.error` only, prefixed `[stockai:<area>]`.
  - **Never write to stdout in `src/core` or `src/mcp`**: stdout carries the MCP protocol.

---

## CONTRACTS (frozen once Phase 0 merges)

Engineer A writes these files in Phase 0 exactly as specified. Both tracks code against them.

### `src/core/types.ts`
```ts
export type Market = 'US' | 'MY';
export const MARKET_META = {
  US: { currency: 'USD', tz: 'America/New_York', closeLocal: '16:30', index: '^GSPC' },
  MY: { currency: 'MYR', tz: 'Asia/Kuala_Lumpur', closeLocal: '17:30', index: '^KLSE' },
} as const; // closeLocal = official close + 30 min buffer
export type Label = 'buy' | 'hold' | 'sell';
export type RiskLevel = 'conservative' | 'balanced' | 'aggressive';
export interface Bar { date: string; open: number; high: number; low: number; close: number; adjClose: number; volume: number }
export interface SignalBreakdown { trend: number; momentum: number; rsi: number; volatility: number;
  values: { close: number; sma50: number; sma200: number; ret63: number; rsi14: number; vol60Ann: number } }
export interface LabelResult { label: Label; score: number; signals: SignalBreakdown }
export interface RiskParams { maxPerStockBp: number; maxVolAnn: number | null; cashBp: number } // bp = basis points (1% = 100)
export const RISK_DEFAULTS: Record<RiskLevel, RiskParams> = {
  conservative: { maxPerStockBp: 1500, maxVolAnn: 0.25, cashBp: 2000 },
  balanced:     { maxPerStockBp: 2500, maxVolAnn: 0.40, cashBp: 1000 },
  aggressive:   { maxPerStockBp: 3500, maxVolAnn: null, cashBp: 0 },
};
export type FeeRule = { kind: 'pct'; bp: number } | { kind: 'flat'; minor: number };
export type RecStatus = 'pending' | 'followed' | 'against' | 'ignored';
export interface RefreshStatus { state: 'idle' | 'running' | 'done' | 'error'; step: string; startedAt: string | null; finishedAt: string | null; error: string | null; dataAsOf: Record<Market, string | null> }
export const SECTOR_WARN_BP = 4000;
export const FOLLOW_WINDOW_DAYS = 3;
export const WHATIF_DAYS = 20;
export const MICRO = 1_000_000;
```

### `src/core/market/market-data.ts` (interface; Track A implements it)
```ts
export interface MarketData {
  getDailyBars(symbol: string, period: '5d'|'1mo'|'3mo'|'6mo'|'1y'|'2y'|'5y'): Promise<Bar[]>; // raw + adjusted merged by date
  close(): Promise<void>;
}
```

### `src/core/reasons/reason-writer.ts` (interface; Track A implements it)
```ts
export interface ReasonInput { ticker: string; name: string; label: Label; score: number; signals: SignalBreakdown }
export interface ReasonOutput { ticker: string; text: string; source: 'ai' | 'template' }
export interface ReasonWriter { write(market: Market, tradeDate: string, items: ReasonInput[]): Promise<ReasonOutput[]> } // MUST return one per input, never throw
```

### `src/core/calendar.ts` (implemented in Phase 0 by A; pure)
```ts
export function tradingDays(indexBarDates: string[]): string[];              // sorted unique
export function addTradingDays(days: string[], from: string, n: number): string | null; // null if not yet known
export function lastCompletedDate(market: Market, barDates: string[], now: Date): string | null; // drops today's bar if market-local time < closeLocal
```

### Database schema: `src/core/db/schema.ts` (Drizzle 0.45.4)

| Table | Columns | Keys |
|---|---|---|
| `stocks` | `id` int PK autoinc · `ticker` text unique · `market` text · `name` text · `sector` text · `on_list` bool · `is_index` bool | |
| `daily_bars` | `stock_id` · `date` text · `open` `high` `low` `close` real (raw) · `adj_close` real · `volume` int | PK(`stock_id`,`date`) |
| `label_snapshots` | `stock_id` · `trade_date` · `label` · `score` int · `signals` text (JSON `SignalBreakdown`) | PK(`stock_id`,`trade_date`) |
| `reason_cache` | `stock_id` PK · `trade_date` · `text` · `source` | **Overwritten daily.** Never keep AI text beyond today (PRD R1). |
| `suggestions` | `id` · `created_at` · `trade_date` · `market` · `budget_minor` int · `risk` · `fee_rule` text JSON · `cash_minor` int · `summary` text (template) | |
| `suggestion_lines` | `id` · `suggestion_id` · `stock_id` · `weight_bp` int · `qty_micro` int · `price` real · `cost_minor` int · `fee_minor` int · `tracked` bool | |
| `recommendations` | `id` · `source` (`'suggestion'`\|`'label_flip'`) · `suggestion_line_id` nullable · `stock_id` · `action` (`'buy'`\|`'sell'`) · `price_at_rec` real (raw close) · `rec_date` · `deadline_date` nullable (filled once known) · `status` · `trade_id` nullable | |
| `trades` | `id` · `date` · `stock_id` · `side` (`'buy'`\|`'sell'`) · `qty_micro` int · `price` real · `fee_minor` int · `recommendation_id` nullable · `source` (`'app'`\|`'mcp'`) · `created_at` | |
| `settings` | `key` text PK · `value` text (JSON) | |

Settings keys:
- `fee:US`, `fee:MY`: a `FeeRule`, default `{kind:'pct',bp:0}`.
- `lastVisit:US`, `lastVisit:MY`: an ISO timestamp.
- `lastFetchAt:US`, `lastFetchAt:MY`: an ISO timestamp, written by refresh.
- `risk:<level>`: an optional override.

### `src/core/db/client.ts`
```ts
// NOTE: do NOT add `import 'server-only'` here — this file is shared with the MCP server (tsx), where it would throw.
export function getDb(path = process.env.STOCKAI_DB_PATH ?? join(process.cwd(), 'data', 'stockai.db')): BetterSQLite3Database<typeof schema>;
// singleton via globalThis (survives Next hot reload); mkdir data/; pragma journal_mode=WAL, busy_timeout=5000, foreign_keys=ON; runs migrate() from ./drizzle synchronously on first open
```

### File ownership

| Owner | Paths |
|---|---|
| **A, Phase 0 (then frozen)** | `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `drizzle.config.ts`, `.gitignore`, `.env.example`, `src/core/types.ts`, `src/core/errors.ts`, `src/core/calendar.ts`, `src/core/db/**`, `drizzle/**`, `src/core/market/market-data.ts`, `src/core/reasons/reason-writer.ts`, `src/core/journal/status.ts` (stub only), `scripts/seed.ts`, `src/components/ui/**` (shadcn) |
| **B, Phase 0** | `spikes/**`, `fixtures/**` |
| **Track A** | `src/core/market/**` (except `market-data.ts`), `src/core/indicators/**`, `src/core/labels/**`, `src/core/reasons/**` (except `reason-writer.ts`), `src/core/refresh/**`, `src/core/metrics/**`, `src/app/api/refresh/**` (stub in Phase 0, real in 1A.6), `scripts/label-sanity.ts` |
| **Track B** | `src/core/portfolio/**`, `src/core/journal/**` (replaces the bodies of the `status.ts` stub), `src/core/queries/**`, `src/mcp/**`, `src/app/**` (except `api/refresh`), `src/components/**` (except `ui/`), `scripts/seed-fake.ts`, `.mcp.json` |

**Metrics contract.** Track A implements this and Track B's queries and MCP call it. The signature is frozen, and A creates a stub in Phase 0 that returns nulls:
```ts
// src/core/metrics/index.ts
export interface Metrics { followThrough: number | null; missedGain: number | null; guardrail: { followedRet: number | null; indexRet: number | null; pass: boolean | null };
  whatIf: Record<number /* recommendation id */, { ifFollowed: number | null; whatYouDid: number | null }>;
  tradeOutcome: Record<number /* trade id */, number | null> }
export function getMetrics(db: Db, market: Market): Metrics;
```

**Cross-track calls:**
- Track B's UI calls `POST /api/refresh` and `GET /api/refresh`, using the `RefreshStatus` contract.
- Track A's refresh calls `updateRecommendationStatuses(db, market)` from Track B's `src/core/journal/status.ts`, and `createLabelFlipRecs(db, market, tradeDate)` from the same file. **Both signatures are frozen here:**
  ```ts
  export function updateRecommendationStatuses(db: Db, market: Market, days: string[]): void;
  export function createLabelFlipRecs(db: Db, market: Market, tradeDate: string): void; // compares snapshot(tradeDate) vs previous snapshot for held stocks
  ```
  Engineer A creates `src/core/journal/status.ts` in Phase 0 as a **stub**: both functions are no-ops with `// TODO Track B`. Track B replaces the bodies.

---

## IMPLEMENTATION PLAN

### Phase 0A: Foundation (Engineer A, on `main`, about 45 minutes)
Scaffold the app, install pinned dependencies, then build the contracts, the schema with its migration, the calendar, the seed, and shadcn base components. Push to `main`.

### Phase 0B: Spikes S1 and S2 (Engineer B, on `main`, about 45 minutes)
**Depends on:** checkpoint 0A.2. A pushes the scaffold and pinned dependencies about 10 minutes in; B pulls it and runs `npm ci` before starting.
**Independent of:** the rest of 0A (B touches only `spikes/` and `fixtures/`).
Run the Go and Yahoo-MCP spikes from plain `tsx` scripts. Save real responses as fixtures. Record the decisions in `spikes/RESULTS.md`.
**Push only after 0A is on `main`:** `git pull --rebase` first.

### Phase 1A: Data, labels, reasons, refresh and metrics (Engineer A, branch `track-a`)
**Depends on:** 0A and 0B (it needs S2's real record keys and S1's result).
**Independent of:** 1B.

### Phase 1B: Portfolio, journal, queries, UI and MCP server (Engineer B, branch `track-b`)
**Depends on:** 0A, and 0B's fixtures (used for `seed-fake`).
**Independent of:** 1A. It develops against `seed-fake` data until 1A merges.

### Phase 2: Merge and validate (both)
**Depends on:** 1A and 1B.
Merge `track-a` first, then `track-b`. Run every validation level, the real-data walkthrough, and register the MCP server.

---

## STEP-BY-STEP TASKS

### ── Phase 0A: Engineer A ──

#### 0A.1 CREATE the Next.js scaffold in the repo root
- **IMPLEMENT:** `create-next-app` refuses a non-empty folder, and the repo holds `PRD.md` and `ARCHITECTURE.md`. So scaffold into a sibling folder and copy the files across:
  ```bash
  cd .. && npx --yes create-next-app@16.5.0 stockai-scaffold --ts --app --tailwind --eslint --src-dir --use-npm --import-alias "@/*" --no-react-compiler --no-cache-components --disable-git
  cp -r stockai-scaffold/. StockAI/ && rm -rf stockai-scaffold && cd StockAI
  ```
  Keep the generated `AGENTS.md`.
- **GOTCHA:** `--no-cache-components` is mandatory (see Docs). Pass the project name as a positional argument, or a prompt appears.
- **VALIDATE:** `npm run build` succeeds.
- **SATISFIES:** foundation for all stories.

#### 0A.2 UPDATE `package.json`: dependencies and scripts
- **IMPLEMENT:**
  ```bash
  npm i drizzle-orm@0.45.4 better-sqlite3@13.2.0 @modelcontextprotocol/client@2.4.0 @modelcontextprotocol/server@2.4.0 zod@4.6.7 openai@7.69.0 lightweight-charts@5
  npm i -D drizzle-kit@0.31.11 @types/better-sqlite3@9.6.0 vitest@5.1.2 fast-check@4.11.0 tsx@4.23.15
  ```
  Scripts:
  - `"dev": "next dev -H 127.0.0.1 -p 3000"`
  - `"start": "next start -H 127.0.0.1 -p 3000"`
  - `"test": "vitest run"`
  - `"typecheck": "tsc --noEmit"`
  - `"db:generate": "drizzle-kit generate"`
  - `"db:seed": "tsx scripts/seed.ts"`
  - `"mcp": "tsx src/mcp/server.ts"`
- **GOTCHA:**
  - Both servers default to 0.0.0.0. The `-H 127.0.0.1` flag is a security requirement (ARCHITECTURE "Boundaries").
  - better-sqlite3 13.2.0 ships a prebuilt `win32-x64` binary, so no build tools are needed. It's auto-externalised by Next 16, so `next.config.ts` needs no change.
- **VALIDATE:** `npm ls better-sqlite3 drizzle-orm @modelcontextprotocol/client` shows the pinned versions.
- **CHECKPOINT:** commit "Scaffold Next.js app with pinned deps" and **`git push` to `main` now**, so Engineer B can start Phase 0B.
- **SATISFIES:** ARCHITECTURE stack.

#### 0A.3 CREATE `vitest.config.ts`, `.env.example`, and UPDATE `.gitignore`
- **IMPLEMENT:**
  - Vitest: `environment: 'node'`, `include: ['src/**/*.test.ts','scripts/**/*.test.ts']`, and alias `server-only` to an empty stub at `src/test/server-only-stub.ts`.
  - `.env.example`:
    ```
    OPENCODE_GO_API_KEY=
    STOCKAI_DB_PATH=
    STOCKAI_AI_ENABLED=true
    ```
  - `.gitignore` adds `data/` and `.env.local`. Check that it already contains `.env*` or add it.
- **GOTCHA:** never name a variable `NEXT_PUBLIC_*` for the key.
- **VALIDATE:** `npx vitest run --passWithNoTests` exits 0.
- **SATISFIES:** boundaries (secrets).

#### 0A.4 CREATE the contract files and stubs
Files: `src/core/types.ts`, `errors.ts`, `market/market-data.ts`, `reasons/reason-writer.ts`, plus the stubs `journal/status.ts`, `metrics/index.ts` and `app/api/refresh/route.ts`.
- **IMPLEMENT:** exactly as in "Contracts". `StockAiError extends Error` with a `code: string`.
- **Stubs:**
  - `status.ts`: no-op bodies.
  - `metrics/index.ts`: `getMetrics` returns nulls and empty records.
  - `api/refresh/route.ts`: `GET` and `POST` both return `{state:'done', step:'stub', …, dataAsOf:{US:null, MY:null}}`. This keeps Track B's `RefreshBar` from getting 404s against `fake.db`.
- **VALIDATE:** `npm run typecheck`
- **SATISFIES:** the contract for both tracks.

#### 0A.5 CREATE `src/core/db/schema.ts`, `client.ts`, `drizzle.config.ts`; GENERATE the migration
- **IMPLEMENT:**
  - The schema follows the Contracts table.
  - `drizzle.config.ts`: `defineConfig({ dialect:'sqlite', schema:'./src/core/db/schema.ts', out:'./drizzle', dbCredentials:{ url:'data/stockai.db' } })`.
  - Run `npm run db:generate`, and commit `drizzle/`.
  - `client.ts` as in Contracts, using `drizzle({ client: sqlite, schema })` from `drizzle-orm/better-sqlite3` and `migrate(db,{migrationsFolder: join(process.cwd(),'drizzle')})`, which runs synchronously.
  - Export `type Db = ReturnType<typeof getDb>`.
- **GOTCHA:**
  - In Drizzle 0.45 the third argument of `sqliteTable` returns an **array**: `(t) => [primaryKey({columns:[t.stockId,t.date]})]`.
  - The migrations folder is resolved from `cwd`. The MCP server must therefore run with `cwd` set to the repo root; the registration command in Phase 2 sets it.
- **VALIDATE:** `npx tsx -e "import('./src/core/db/client.ts').then(m=>{m.getDb();console.log('ok')})"`. This creates `data/stockai.db` and prints ok.
- **SATISFIES:** the data model.

#### 0A.6 CREATE `src/core/calendar.ts` + `calendar.test.ts`
- **IMPLEMENT:** the three functions from Contracts.
  - `lastCompletedDate` takes the market-local date and time with `Intl.DateTimeFormat(…,{timeZone})`. If the newest bar's date equals the local date and the local time is before `closeLocal`, it returns the previous bar date.
- **TESTS:**
  - US at 22:00 MYT, which is 09:00 ET on the same day: today's bar is dropped.
  - US at 17:00 ET: today's bar is kept.
  - MY on a Saturday: the last bar is kept.
  - `addTradingDays` past the known days returns `null`.
- **VALIDATE:** `npx vitest run src/core/calendar.test.ts`
- **SATISFIES:** ARCHITECTURE "today = last completed session". Also PRD §5's 3-day and 20-day windows.

#### 0A.7 CREATE `scripts/seed.ts`
- **IMPLEMENT:** upsert the 55 stocks plus 2 indexes from "Seed data" by ticker. Insert the default settings (`fee:US` and `fee:MY` set to `{kind:'pct',bp:0}`) only if they're missing. The script is idempotent.
- **VALIDATE:** `npm run db:seed` twice, then `npx tsx -e "…count stocks…"` prints 57.
- **SATISFIES:** PRD O2 and story 2.

#### 0A.8 ADD shadcn/ui
- **IMPLEMENT:**
  ```bash
  npx shadcn@latest init -d
  npx shadcn@latest add button card input select table badge tabs alert dialog label -y
  ```
  These go in `src/components/ui/`.
- **GOTCHA:** verify the non-interactive flags with `npx shadcn@latest init --help` before running. If `-d` doesn't exist, use the flag the help lists for "use defaults".
- **VALIDATE:** `npm run build`
- **SATISFIES:** the clean UI decision.

#### 0A.9 COMMIT and push to `main`, then create `track-a`
- **VALIDATE:** `npm run typecheck && npm run lint && npm test && npm run build`, all green. Then:
  ```bash
  git push && git switch -c track-a
  ```

### ── Phase 0B: Engineer B (only `spikes/` and `fixtures/`) ──

#### 0B.1 USER ACTION, then CREATE `spikes/s1-go.ts` (spike S1, 30-minute timebox)
- **PREREQ:** the user enables **Settings › Privacy › Regions: Global** in the OpenCode console and puts `OPENCODE_GO_API_KEY` in `.env.local`.
- **IMPLEMENT:** a standalone script that needs no app code.
  - Client: `new OpenAI({ apiKey, baseURL:'https://opencode.ai/inference/go/openai/v1', defaultHeaders:{ 'User-Agent':'stockai/0.1.0', 'x-opencode-session':'ses_stockai_spike' } })`.
  - Call `chat.completions.create({ model:'deepseek-v4.1-flash', messages:[system, user] })`. The user message holds 25 fake `ReasonInput` objects, and the prompt asks for **only** JSON `{"reasons":[{"ticker":"...","text":"..."}]}` with each text at most 160 characters.
  - Strip any code fences, then `JSON.parse`. Count the valid items and log the latency.
  - Load the env with `process.loadEnvFile('.env.local')`, which is built into Node 24.
- **DECISION RULE (ARCHITECTURE S1):**
  - If all 25 come back valid → **Go** (record `S1=go`).
  - If the call is blocked (401/403/404) or the JSON is unreliable after 3 tries → record `S1=template`. The build continues with fixed-text reasons only (user decision). The user picks Console pay-as-you-go later.
- **VALIDATE:** `npx tsx spikes/s1-go.ts` prints `valid=25/25` or an error. Record the result in `spikes/RESULTS.md`.
- **SATISFIES:** PRD R2 and story 6.

#### 0B.2 CREATE `spikes/s2-yahoo.ts` (spike S2, 30-minute timebox)
- **IMPLEMENT:**
  - Connect with `Client` from `@modelcontextprotocol/client` and `StdioClientTransport` from `@modelcontextprotocol/client/stdio`, using `{command:'uvx', args:['--from','mcp-yahoo-finance==0.2.0','mcp-yahoo-finance'], stderr:'pipe'}`. Allow a 120 s timeout for the first connect.
  - For `AAPL`, `MSFT`, `1155.KL`, `5347.KL`, `^GSPC` and `^KLSE`, call `get_historical_stock_prices` with `{symbol, period:'5y', interval:'1d', adjusted:true}`, then again with `adjusted:false`.
  - Write each result to `fixtures/yahoo/<symbol>-<adj|raw>.json`. `^` becomes `_` in file names.
  - Also call `get_rich_quote` once for `1155.KL` and save it.
  - Print the real record keys, the bar count and the first and last dates.
- **DECISION RULE:**
  - If both `.KL` tickers and both indexes return at least 750 daily bars (about 3 years) → **adopt 0.2.0**.
  - If the history is capped → try `uvx --from yfmcp==<latest> yfmcp` (narumiruna/yfinance-mcp) and record the switch.
  - Record the **exact record keys** (`Date`/`Close`/…) and the date format in `RESULTS.md`. **Track A's adapter is built from these.**
- **GOTCHA:**
  - On Windows the transport resolves `uvx.exe` through PATH.
  - The child process gets only an env allowlist. If a proxy or `UV_*` variables are needed, pass `env: {...getDefaultEnvironment(), ...}`.
- **VALIDATE:** `npx tsx spikes/s2-yahoo.ts` prints the bar counts, and the fixtures exist.
- **SATISFIES:** PRD R3, O3 and story 4.

#### 0B.3 COMMIT `spikes/` and `fixtures/` to `main`, then create `track-b`
- **VALIDATE:** after 0A.9 has pushed:
  ```bash
  git pull --rebase && git push && git switch -c track-b
  ```
  Message Engineer A the `RESULTS.md` summary.

### ── Phase 1A: Engineer A (branch `track-a`) ──

#### 1A.1 CREATE `src/core/market/yahoo-mcp.ts` + `yahoo-mcp.test.ts`
- **IMPLEMENT:** `createYahooMarketData(): Promise<MarketData>`.
  - It opens one MCP client per instance.
  - `getDailyBars` calls history twice, once adjusted and once raw, and merges them by `Date` into `Bar`. `close` is raw; `adjClose` is the adjusted `Close`.
  - Read `structuredContent`, falling back to `JSON.parse(content[0].text)`.
  - On `isError`, throw `StockAiError('MARKET_DATA', message)`.
  - **Use the keys recorded in S2, not guesses.**
- **TESTS:** a parse-and-merge unit test over the `fixtures/yahoo/*.json` files, with no network: the merge is correct, dates are sorted, and duplicates are removed.
- **VALIDATE:** `npx vitest run src/core/market`
- **SATISFIES:** story 4 and ARCHITECTURE "store both price series".

#### 1A.2 CREATE `src/core/indicators/index.ts` + tests (pure functions)
- **IMPLEMENT:**
  - `sma(values, n)`.
  - `rsi(values, 14)`, using Wilder smoothing.
  - `returnOver(values, 63)`.
  - `annualisedVol(values, 60)`: the standard deviation of daily log returns × √252.
  - All of them run on **adjusted** closes and return `null` when there's too little history.
- **TESTS:** compare against hand-computed small arrays. RSI on a strictly rising series is 100. SMA of a constant series equals the constant.
- **VALIDATE:** `npx vitest run src/core/indicators`
- **SATISFIES:** story 2 (reproducible labels).

#### 1A.3 CREATE `src/core/labels/score.ts` + tests
- **IMPLEMENT:** `computeLabel(adjCloses: number[], prev: Label | null): LabelResult | null`. It returns null when there are fewer than 210 bars. The rule below is *proposed*, and S3 sanity-checks it.
  - **Signals:**
    - **trend:** +1 if close > SMA50, otherwise −1; plus +1 if SMA50 > SMA200, otherwise −1. Range −2..2.
    - **momentum:** +1 if ret63 > 5%, −1 if ret63 < −5%, otherwise 0.
    - **rsi:** +1 if RSI14 < 30, −1 if RSI14 > 70, otherwise 0.
    - **volatility:** −1 if vol60Ann > 0.50, otherwise 0.
  - **score** = the sum, from −4 to 4.
  - **Label:**
    - score ≥ 2 → buy
    - score ≤ −2 → sell
    - otherwise → hold
  - **Hysteresis:**
    - If `prev` is buy, stay buy while score ≥ 1.
    - If `prev` is sell, stay sell while score ≤ −1.
- **TESTS:**
  - A strong uptrend gives buy.
  - A downtrend gives sell.
  - With `prev = buy`, a score of 1 stays buy and a score of 0 gives hold.
  - The same input always gives the same output.
- **VALIDATE:** `npx vitest run src/core/labels`
- **SATISFIES:** story 2, ARCHITECTURE labelling rule.

#### 1A.4 CREATE `src/core/reasons/template.ts`, `go-writer.ts`, `index.ts` + tests
- **IMPLEMENT:**
  - **`templateReason(input)`:** deterministic text built from the two largest signal contributions, for example "Price is above its 50- and 200-day averages and up 8% over 3 months." Never empty.
  - **`createGoWriter()`:**
    - Uses the openai client configured as in S1, with `x-opencode-session: ses_stockai_${market}_${tradeDate}`.
    - Sends one batched call per market.
    - Validates the response with zod (`{reasons: {ticker, text: max 200}[]}`).
    - Has a 60 s timeout.
    - **Per item:** if a ticker is missing or its text is invalid, it gets `templateReason` with `source:'template'`. If the whole call fails, it logs to stderr and returns all templates.
  - **`getReasonWriter()`:** returns the template-only writer when `STOCKAI_AI_ENABLED !== 'true'`, the key is missing, or `RESULTS.md` says `S1=template`. In that last case, hard-code the env default in `.env.example` instead.
  - Put `import 'server-only'` **only** in `go-writer.ts`. It's never imported by the MCP server.
- **GOTCHA:**
  - The AI receives only market numbers, never holdings or trades.
  - Never store the AI text anywhere except `reason_cache` (PRD R1).
- **TESTS:**
  - A mocked fetch or client returning partial JSON gives a template for the missing items.
  - A thrown error gives all templates.
  - Output length always equals input length.
- **VALIDATE:** `npx vitest run src/core/reasons`
- **SATISFIES:** story 6.

#### 1A.5 CREATE `src/core/refresh/run-refresh.ts` + `bars-repo.ts` + tests
- **IMPLEMENT:** `runRefresh(db, deps:{marketData:()=>Promise<MarketData>, reasons: ReasonWriter, now: Date}, onStep)`. Single flight: keep one in-flight promise on `globalThis.__stockaiRefresh` and return the existing promise if one is running. Status lives in `globalThis.__stockaiRefreshStatus: RefreshStatus`.
  0. **Fetch gate, per market (prevents about 114 Yahoo calls on every reload).**
     - Skip fetching for a market if `lastFetchAt:<market>` is later than that market's most recent session close, where the close is `closeLocal` on the latest weekday at or before now.
     - Write `lastFetchAt` after a successful fetch.
     - If both markets are gated, skip step 1 entirely and don't spawn uvx. A market holiday just causes one harmless extra fetch.
  1. Open the market data client, then fetch bars **in try/finally** so `close()` always runs.
     - **Raw incremental:** for each stock and index, choose `period` from the gap since its last stored date:
       - nothing stored → `5y`
       - up to 5 days → `5d`
       - up to 1 month → `1mo`
       - up to 3 months → `3mo`
       - up to 1 year → `1y`
       - otherwise → `5y`
     - **Adjusted:** refresh `1y` for every symbol, because adjustments rewrite history after dividends or splits. Upsert by (`stock_id`, `date`).
     - Run about 4 requests in parallel, with a 250 ms gap.
     - If one symbol fails, log it and continue. Record `dataAsOf` per market.
  2. For each market:
     - `days = tradingDays(index bar dates)` and `td = lastCompletedDate(...)`.
     - For each listed stock, find bars up to `td`, run `computeLabel(adjCloses, prevSnapshotLabel)`, and upsert `label_snapshots(td)`.
  3. For each market, call `createLabelFlipRecs(db, market, td)` and then `updateRecommendationStatuses(db, market, days)`. Track B implements both.
  4. For each market: if `reason_cache` already holds rows for `td`, skip. Otherwise call `reasons.write(market, td, items)` and overwrite `reason_cache`.
- **TESTS:**
  - With a fake `MarketData` serving fixtures and a fake writer on a temp DB (`STOCKAI_DB_PATH` set to a tmp file), the snapshots exist for `td` and the reasons are cached.
  - A second run makes no writer call **and no `MarketData` call**, because of the fetch gate.
  - Two concurrent calls make one fetch.
- **VALIDATE:** `npx vitest run src/core/refresh`
- **SATISFIES:** stories 2, 4, 6 and 8 (snapshots feed the banner), and the PRD's refresh-on-open rule.

#### 1A.6 CREATE `src/app/api/refresh/route.ts`
- **IMPLEMENT:**
  - `POST` starts `runRefresh` without awaiting it, then returns `RefreshStatus` with status 202.
  - `GET` returns the current `RefreshStatus`.
  - Add `export const dynamic = 'force-dynamic'`.
  - Wire in the real deps: `createYahooMarketData` and `getReasonWriter`.
- **VALIDATE:**
  ```bash
  npm run dev
  curl -X POST http://127.0.0.1:3000/api/refresh
  ```
  Then poll `curl http://127.0.0.1:3000/api/refresh` until `state:"done"`. The first run takes a few minutes: 57 symbols × 2 plus the uvx install.
- **SATISFIES:** the refresh-on-open contract with Track B.

#### 1A.7 CREATE `scripts/label-sanity.ts` (spike S3, sanity check only, 20 minutes)
- **IMPLEMENT:**
  - Over the last 2 years of stored adjusted bars, replay `computeLabel` day by day with hysteresis for every listed stock.
  - **Report:**
    - the label share
    - the median run length, in trading days
    - the average 20-day forward return by label
- **DECISION RULE:**
  - Pass if all three hold:
    - the median run is at least 10 days
    - no label covers more than 70%
    - the buy forward return is at least the hold and sell forward returns
  - If it fails, note it in `spikes/RESULTS.md` and **do not tune now**. The full sweep is deferred (user decision). If no label is ever buy, raise it with the user in Phase 2.
- **VALIDATE:** `npx tsx scripts/label-sanity.ts` prints the table.
- **SATISFIES:** ARCHITECTURE S3, reduced form.

### ── Phase 1B: Engineer B (branch `track-b`) ──

#### 1B.1 CREATE `scripts/seed-fake.ts`
- **IMPLEMENT:**
  - Run `seed.ts` logic first, by importing it or calling it.
  - Insert the bars from `fixtures/yahoo/*` for the six fixture symbols, and synthesise bars for the other stocks by scaling the AAPL or 1155.KL series. Clearly label this as fake.
  - Insert label snapshots spread across buy, hold and sell, plus template reasons, for the last 2 trade dates. Include at least one label flip.
  - Write to `STOCKAI_DB_PATH=data/fake.db`. Never write to the real DB.
- **VALIDATE:** `STOCKAI_DB_PATH=data/fake.db npx tsx scripts/seed-fake.ts`
- **SATISFIES:** lets 1B develop without waiting for 1A.

#### 1B.2 CREATE `src/core/portfolio/build.ts` + `build.test.ts` (pure, property-tested)
- **IMPLEMENT:** `buildPortfolio({budgetMinor, risk: RiskParams, fee: FeeRule, candidates: {stockId, ticker, sector, price, vol60Ann, label}[]})` returns `{lines, cashMinor, sectorWarnings}`.
  1. Filter to `label==='buy'` and `vol60Ann <= maxVolAnn`, unless `maxVolAnn` is null.
  2. `investable = floor(budget × (10000 − cashBp) / 10000)`.
  3. `w = min(10000/n, maxPerStockBp)` for each stock, where n is the number of candidates.
  4. Per line, `alloc = floor(investable × w / 10000)`.
  5. Fee:
     - pct: `fee = ceil(alloc × bp / (10000 + bp))`
     - flat: `fee = minor`
  6. `qty_micro = floor((alloc − fee) × MICRO / (price × 100))`, with minor units being 1/100 of the currency. Drop the line if `qty_micro <= 0`.
  7. `cost = ceil(qty_micro × price × 100 / MICRO)`. If `cost + fee > alloc`, reduce `qty_micro` by 1 until it fits.
  8. `cashMinor = budget − Σ(cost + fee)`.
  9. Sector warnings: any sector over `SECTOR_WARN_BP` of the invested amount.
- **TESTS:**
  - **fast-check property:** for any budget, any price array and either fee rule, `Σ(cost+fee) + cash === budget`, `cash >= 0`, and `Σ(cost+fee) <= budget`. This is PRD story 1's "Done when".
  - No buy candidates means all cash.
  - Changing the risk level changes the weights (story 5).
  - Two stocks in one sector at 50% each trigger a warning (story 9).
- **VALIDATE:** `npx vitest run src/core/portfolio`
- **SATISFIES:** stories 1, 5 and 9.

#### 1B.3 CREATE `src/core/journal/` with `trades-repo.ts`, `status.ts` (replacing the stub bodies) and `holdings.ts`, + tests
- **IMPLEMENT:**
  - **`recordTrade(db, input)`:**
    - Validate with zod: the ticker exists and is not an index, qty > 0, price > 0, date ≤ today.
    - Insert the trade.
    - Auto-link it to the oldest `pending` recommendation for the same stock, if there is one, where both hold:
      - `rec_date <= trade.date`; never link a trade dated before the recommendation
      - `deadline_date` is **null**, meaning not yet known and so still open, or `>= trade.date`
    - **This is the single function used by both the UI and MCP `log_trade`.**
  - **`createLabelFlipRecs`:** for each stock **currently held**, if the label changed between the previous snapshot and `tradeDate` **to buy or to sell**, insert a recommendation with `source:'label_flip'`, `action` = the new label, and `price_at_rec` = the raw close at `tradeDate`. A change to hold creates nothing.
  - **`updateRecommendationStatuses`:** for each pending recommendation:
    - Fill in `deadline_date = addTradingDays(days, rec_date, 3)` once it's known.
    - A linked trade on the same side within the deadline → `followed`.
    - A linked trade on the opposite side → `against`.
    - Deadline passed with no trade → `ignored`.
  - **`trackSuggestionLine(db, lineId)`:** set `tracked = true` and create a recommendation with `source:'suggestion'` and `action:'buy'`.
  - **`getHoldings(db, market)`:**
    - Net `qty_micro` per stock from trades. The cost basis uses the average-cost method.
    - Market value = net quantity × latest raw close.
    - Return versus the index: the index return from the first trade date to the latest date.
- **TESTS:**
  - Follow, against and ignored paths, using a fixed `days` array.
  - A trade on the recommendation's date while `deadline_date` is null is linked.
  - A trade dated before `rec_date` is not linked.
  - A flip to hold creates no recommendation.
  - A sell of everything removes the holding.
  - Recording the same trade through the function twice gives two trades. No dedup in v1, so document that.
- **VALIDATE:** `npx vitest run src/core/journal`
- **SATISFIES:** stories 3 and 4 (the holdings header), and the PRD §5 journal rules.

#### 1B.4 (moved to Track A as 1A.8 to balance the load; B only calls `getMetrics`)

### ── Phase 1A, continued ──

#### 1A.8 CREATE `src/core/metrics/compute.ts` (pure), `metrics-repo.ts`, and the real `index.ts` (`getMetrics`), + tests
- **NOTE:** reads `recommendations` and `trades`, which Track B writes. The schema is frozen, so Engineer A builds against it with test rows they insert directly.
- **IMPLEMENT:**
  - **`followThrough`** = followed / (followed + against + ignored). Pending recommendations are excluded. With no data, return null.
  - **`whatIf(rec | trade)`:** the return from `price_at_rec` (or the trade price) to the raw close `WHATIF_DAYS` trading days later. It's null if that day isn't reached yet.
    - **For a buy:** "if followed" = that return.
    - **For a sell:** "if followed" = minus that return, i.e. the loss avoided.
  - **`missedGain`** = the mean "if followed" return over *ignored* recommendations. "What you did" counts as 0 (cash).
  - **`guardrail`:** the mean 20-day return of followed buy trades minus the mean index return over the same windows. It passes when ≥ 0.
- **TESTS:** use hand-made bars and recommendations. Cover null handling when fewer than 20 days have passed.
- **VALIDATE:** `npx vitest run src/core/metrics`
- **SATISFIES:** PRD §7 and story 7.

### ── Phase 1B, continued ──

#### 1B.5 CREATE `src/core/queries/` (read models for the UI and MCP)
- **IMPLEMENT:**
  - **`getDashboard(db, market)`** returns:
    - per listed stock: ticker, name, sector, price, change %, 63 closes for the sparkline, label, reason text and source
    - `holdings` with their return and the index return
    - `labelChangesSinceLastVisit`, with held stocks first
    - `dataAsOf`
  - **`markVisited(db, market)`.** The banner compares the latest snapshot against the snapshot at the last trade date on or before `lastVisit`.
  - **`getChart(db, ticker, range: '1M'|'3M'|'1Y')`.**
  - **`getLatestSuggestion`** and **`getJournal`**.
  - Metrics come from `getMetrics` in `src/core/metrics`, owned by Track A and stubbed in Phase 0.
  - **Reason fallback:** when there's no `reason_cache` row for the latest `td`, return `templateReason`. Import it from `../reasons/template`, which Track A owns. **Coordinate:** until 1A merges, keep a local copy at `queries/template-fallback.ts` and delete it in Phase 2.
- **VALIDATE:** run `npx vitest run src/core/queries` against `data/fake.db`, through a test that seeds a temp DB.
- **SATISFIES:** stories 2, 4 and 8.

#### 1B.6 CREATE the UI pages and components (Tailwind + shadcn; keep it minimal, PRD story 4)
- **IMPLEMENT:** every page has `export const dynamic = 'force-dynamic'`. Pages are server components that read through `queries`. Interactive parts are client components that call API routes.
  - **`src/app/layout.tsx`:**
    - a nav with Dashboard, Suggest, Journal and Settings
    - a US/MY market switch, stored in a cookie
    - the footer disclaimer component `Disclaimer` ("Educational tool, not licensed financial advice")
  - **`src/app/page.tsx` (dashboard):**
    - `RefreshBar` (client): on mount it sends `POST /api/refresh`, polls `GET` every 2 s, and calls `router.refresh()` when done. It shows "Data as of …".
    - `SinceLastVisitBanner` shows the label changes since the last visit.
    - **Visit timing (story 8):** `RefreshBar` sends `POST /api/visit` (`markVisited`) only **after** the refresh reports `done` **and** `router.refresh()` has rendered the banner with the new snapshots. If the visit were marked on first render, the pre-refresh state would move `lastVisit` to today and that day's flips would never show.
    - A holdings header: value, return and index return.
    - `StockTable`: rows with ticker, name, price, %, an SVG `Sparkline` (about 80×24 px), a `LabelBadge` (buy green, hold grey, sell red) and the one-line reason.
    - Clicking a row opens `StockChartDialog`, which uses lightweight-charts v5: `createChart`, then `chart.addSeries(LineSeries)` with 1M/3M/1Y tabs, fetching `GET /api/chart?ticker=&range=`.
  - **`src/app/suggest/page.tsx`:**
    - a form with budget (in major units, converted to minor), a risk select and a market (defaulting to the current one)
    - `POST /api/suggestions` builds the portfolio, saves the suggestion and its lines, and returns them
    - the result table: ticker, weight, quantity (6 decimals), cost and fee
    - a cash line and the sector warnings
    - a template summary, for example "4 Buy stocks, 10% kept as cash (Balanced)"
    - a "Track" button per line, which calls `POST /api/suggestions/lines/:id/track`
  - **`src/app/journal/page.tsx`:**
    - a record-trade form that `POST`s to `/api/trades` through `recordTrade`
    - a list of recommendations with a status badge and "if followed" / "what you did" over 20 days
    - a trades list
    - a metrics card with follow-through %, missed-gain and the guardrail pass/fail
  - **`src/app/settings/page.tsx`:**
    - the fee rule per market
    - an on/off toggle for each seeded stock
- **GOTCHA:**
  - lightweight-charts touches `window`, so load it only in a client component, using `'use client'` and a dynamic import inside `useEffect`.
  - Add the attribution link that lightweight-charts' licence requires to the chart dialog.
  - Turn API-route errors into `{error:{code,message}}` and show them in an `Alert`.
- **VALIDATE:**
  - `STOCKAI_DB_PATH=data/fake.db npm run dev`, then open http://127.0.0.1:3000.
  - Every page renders. The dashboard shows a label and reason on all 55 rows. The suggestion stays within the budget.
  - Then run `npm run build`.
- **SATISFIES:** stories 1–5, 7–9 and the disclaimer.

#### 1B.7 CREATE `src/mcp/server.ts` (StockAI's own MCP server) + `server.test.ts`
- **IMPLEMENT:**
  - Use `serveStdio(() => { const s = new McpServer({name:'stockai', version:'0.1.0'}); …; return s; })` from `@modelcontextprotocol/server/stdio`. Schemas use zod 4.
  - **Read tools:**
    - `list_stocks({market})`: label, reason and price per stock
    - `get_latest_suggestion({market})`
    - `get_holdings({market})`
    - `get_journal({market, since?})`
    - `get_metrics({market})`
  - **The one write tool:** `log_trade({ticker, side, quantity, price, date?, fee?, recommendationId?})`. It converts to `qty_micro` and minor units, then calls `recordTrade`, with `source:'mcp'`.
  - Results are `{content:[{type:'text', text: JSON.stringify(data)}]}`. Validation errors come back as `isError: true`.
- **GOTCHA:**
  - **No stdout writes.** Use `console.error` only.
  - Import nothing from `src/app` and nothing that imports `server-only` or `go-writer`.
  - Relative imports only.
  - The server never calls Yahoo or the AI. A missing reason falls back to the template.
- **TESTS:** an in-process test that calls the tool handlers directly against a temp DB. `log_trade` creates the same row as `recordTrade`.
- **VALIDATE:**
  - `npx vitest run src/mcp`
  - `echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | STOCKAI_DB_PATH=data/fake.db npx tsx src/mcp/server.ts` lists 6 tools. If the bare `tools/list` without `initialize` is rejected, use `npx @modelcontextprotocol/inspector` instead.
- **SATISFIES:** story 10.

#### 1B.8 CREATE `.mcp.json` (Claude Code project MCP config)
- **IMPLEMENT:**
  ```json
  {"mcpServers":{"stockai":{"command":"npx","args":["tsx","src/mcp/server.ts"],"env":{"STOCKAI_DB_PATH":"data/stockai.db"}}}}
  ```
  Also add an OpenCode `opencode.json` snippet in comments in `README.md`, under `mcp.stockai` with `type: "local"`. OpenCode isn't installed, so this is untested.
- **VALIDATE:** in Phase 2, `claude mcp list` shows `stockai` as connected.
- **SATISFIES:** story 10.

### ── Phase 2: Both engineers ──

#### 2.1 MERGE `track-a`, then `track-b`, into `main`
- **IMPLEMENT:** `git switch main && git merge --no-ff track-a`, then `git merge --no-ff track-b`.
  - Expected conflict: `src/core/journal/status.ts`. Take track-b's version, which holds the real implementation.
  - Delete `src/core/queries/template-fallback.ts` and point imports at `src/core/reasons/template.ts`.
- **VALIDATE:** `npm run typecheck && npm run lint && npm test && npm run build`

#### 2.2 Real-data run
- **IMPLEMENT:**
  1. Delete `data/stockai.db`, then run `npm run db:seed` and `npm run dev`.
  2. Open the dashboard and wait for the first refresh: about 114 calls plus the uvx install.
  3. Run `npx tsx scripts/label-sanity.ts`.
- **VALIDATE:** Level 4 manual checks below.

#### 2.3 Register the MCP server and try it from Claude Code
- **VALIDATE:**
  - `claude mcp list` shows `stockai` connected.
  - Ask "list StockAI US stocks labelled sell" and get a sensible answer.
  - "Log a trade: bought 0.5 AAPL at 190 today" shows up in `/journal`.

---

## TESTING STRATEGY

### Unit Tests
Run with Vitest under `node`. Every pure module gets table-driven tests: calendar, indicators, labels, portfolio, metrics, template reasons. Fixtures come from S2's real Yahoo JSON in `fixtures/yahoo`. No test touches the network.

### Integration Tests
These run on a temp SQLite database, created per test by setting `STOCKAI_DB_PATH` to a tmp file and running the migrations:
- refresh with a fake `MarketData` and a fake `ReasonWriter`
- the journal status lifecycle
- MCP handlers against the DB

### Property Tests
fast-check on `buildPortfolio`: never over budget, and the money totals always reconcile.

### Edge Cases
- The app is opened at 22:00 MYT on a US trading day. The incomplete US bar must be ignored (calendar test).
- A ticker returns `NO_DATA`. Refresh continues, and the stock shows "no data" with no label.
- There are fewer than 210 bars, for a new listing. The label is null and shown as "not enough history".
- There are no buy-labelled stocks. The suggestion is 100% cash, with a message.
- The budget is smaller than one fee. The suggestion has no lines and everything stays as cash.
- The AI returns 24 of 25 reasons. The missing one uses the template.
- The AI key is missing or blocked. All reasons come from the template, and the app still works.
- Two browser tabs open at once. Only one refresh runs.
- A sell-all trade, and a sell larger than the holding. The second is rejected with a validation error.
- `log_trade` names an unknown ticker or an index. It returns `isError`.
- A Bursa fractional quantity, e.g. 37.5 shares. It's allowed by the PRD decision and displayed with 6 decimals.

---

## VALIDATION COMMANDS

### Level 1: Syntax & Style
```bash
npm run typecheck
npm run lint
```

### Level 2: Unit Tests
```bash
npm test
```

### Level 3: Integration Tests
```bash
npx vitest run src/core/refresh src/core/journal src/mcp
npm run build
```

### Level 4: Manual Validation (real data, after Phase 2.2)
1. Open `http://127.0.0.1:3000`. Using the machine's LAN IP from another device must **fail**, because the server is bound to 127.0.0.1.
2. The dashboard (US and MY) shows a label and reason on every listed stock (story 2). The sparklines render, and clicking a row opens the 1M/3M/1Y chart (story 4).
3. Suggest with a budget of 1000, Balanced, US. The total plus cash equals 1000 exactly (story 1). Switching to Conservative changes the mix (story 5).
4. Track one line, then record a matching trade in the journal. The recommendation shows `followed` (story 3).
5. Set a fee of 1% and suggest again. The budget still holds.
6. In `.env.local`, set `STOCKAI_AI_ENABLED=false`, delete today's `reason_cache` rows, and reload. The reasons still show, now from the template (story 6).
7. Reload twice. The second load triggers **no AI call and no Yahoo fetch** (check the server stderr log for `[stockai:refresh] fetch gated`).
8. A label flip on a held stock (force one by editing a snapshot in `fake.db`) appears in the banner on the first open after the refresh. It is gone on the next open.

### Level 5: Additional Validation
- **Spike S1:** `npx tsx spikes/s1-go.ts`
- **Spike S2:** `npx tsx spikes/s2-yahoo.ts`
- **Spike S3:** `npx tsx scripts/label-sanity.ts`
- **MCP server:** `claude mcp list`, then manual queries (Phase 2.3).

---

## ACCEPTANCE CRITERIA

- [ ] **AC1 (story 1):** a suggestion's total cost plus fees never exceeds the budget. A property test proves it, and manual step 3 shows it.
- [ ] **AC2 (story 2):** every listed stock shows a buy/hold/sell label and a non-empty reason. A stock without enough history shows "not enough history".
- [ ] **AC3 (story 3):** recorded trades link to recommendations, and each recommendation shows followed, went against, ignored or pending.
- [ ] **AC4 (story 4):** the dashboard shows price, change %, a sparkline, the label and reason, and a 1M/3M/1Y chart. The header shows holdings and the index return.
- [ ] **AC5 (story 5):** a form with budget, risk and market produces the suggestion, and changing the risk level changes it.
- [ ] **AC6 (story 6):** reasons come from DeepSeek through Go when S1 passed. Otherwise, and on any AI failure, they come from the template. AI text is kept for today only.
- [ ] **AC7 (story 7):** the "what if" return over 20 trading days shows for trades and ignored recommendations once the window has passed.
- [ ] **AC8 (story 8):** the since-last-visit banner lists label changes, with held stocks first.
- [ ] **AC9 (story 9):** a sector warning appears when any sector is above 40%, on both the suggestion and the holdings.
- [ ] **AC10 (story 10):** the `stockai` MCP server lists 6 tools, answers questions in Claude Code, and `log_trade` creates a journal entry.
- [ ] **AC11:** the server binds only to 127.0.0.1. The Go key is never sent to the browser. There are no background jobs.
- [ ] **AC12:** all Level 1–3 commands pass. `spikes/RESULTS.md` records S1, S2 and S3.

---

## COMPLETION CHECKLIST

- [ ] All tasks completed in order (0A ∥ 0B, then 1A ∥ 1B, then 2)
- [ ] Each task's validation passed when the task was done
- [ ] Level 1–3 commands green on `main` after the merge
- [ ] Manual Level 4 walkthrough done on real data
- [ ] `spikes/RESULTS.md` filled in
- [ ] No contract file was changed after Phase 0 without agreement from both engineers

---

## OPEN QUESTIONS / ASSUMPTIONS

- **Assumed:** the label thresholds and hysteresis in 1A.3 are *proposed*. S3 is only a sanity check, and the full sweep is deferred (user decision).
- **Deviation from the PRD, awaiting the user's confirmation:** the PRD says the AI writes "a short explanation of the portfolio". This plan uses a **template summary** instead, to save time and avoid storing AI text (PRD R1). Confirm before execution, or add it later.
- **Assumed:** if S1 fails, the build continues with template reasons, and the choice of AI route returns to the user (user decision).
- **Open:** do the OpenCode Go terms allow this use? Email OpenCode support (PRD R1). The decision to go ahead with Go is the user's.
- **Open:** whether `x-opencode-session` accepts any string. S1 tests it.
- **Open:** the exact record keys from `mcp-yahoo-finance`. S2 records them, and 1A.1 depends on them.
- **Assumed:** the KLCI seed list is valid until 2026-12-21, when the index expands to 50. Re-seeding is a follow-up.
- **Assumed:** settings only toggle seeded stocks. Adding a brand-new ticker is deferred.
- **Assumed:** "what you did instead" for an ignored recommendation counts as 0% (you held cash).

## NOTES (open canvas)

**Why the tracks split this way.** Track A owns everything that *writes* market-derived data: bars, snapshots and reasons. Track B owns everything that *writes* user-derived data (suggestions, recommendations, trades) and every *read* surface (UI, queries, MCP). The only cross-calls are:
- the refresh route (an HTTP contract, `RefreshStatus`)
- two journal functions with frozen signatures and a Phase 0 stub
- the template reason fallback, kept as a temporary duplicate until the merge

That keeps merge conflicts to one known file.

**Track balance.** Metrics moved from B to A (1A.8), because B carries the whole UI plus MCP, making it the critical path. If A finishes early, A takes 1B.7 (the MCP server) after messaging B. Its only dependencies are `recordTrade` and `queries`.

**Confidence for one-pass execution: 7/10.** The main risks:
- Yahoo MCP record keys and rate limits, settled by S2
- Go access (Regions: Global, terms, headers), settled by S1
- Track B's UI volume in the time available

The cut list below limits the third risk.

**Why there are two Yahoo calls per symbol.** The server returns either adjusted or raw prices, never both. Labels need adjusted closes, because splits and dividends would otherwise look like crashes. The "what if" and the journal need raw closes, because you trade at raw prices. Adjusted history changes after every dividend, so it's re-fetched over `1y` each day, while raw bars are fetched incrementally. 1y is about 250 bars, enough for SMA200 plus a 63-day window. The full 5y adjusted history is only needed by the S3 script, which uses what the first refresh stored.

**Timing risk.** The first real refresh makes 114 MCP calls plus a uvx cold start, which could take 3–6 minutes. The UI shows the step and the cached state meanwhile. If Yahoo rate-limits (HTTP 429 shows up as `UPSTREAM_ERROR`), lower the concurrency to 2.

**If the time runs short, cut in this order:**
1. the Settings page: hard-code fees to 0
2. the chart dialog: sparklines only
3. the guardrail metric
4. S3

Never cut the budget property test, the template fallback or the 127.0.0.1 binding.

## AMENDMENTS

- 2026-12-03 — **S1 and S2 results (see `spikes/RESULTS.md`):**
  - S1=go. The Go endpoint and headers in this plan work as written. Raise the Go writer timeout in 1A.4 from 60 s to **120 s**, because a 25-item call takes 25–36 s. The prompt must ask for plain language with no raw numbers.
  - S2=adopt `mcp-yahoo-finance` 0.2.0. The raw response (`adjusted:false`) already carries `Adj Close`, so **one call per symbol is enough**: map `close = Close` and `adjClose = Adj Close`. This replaces the two-calls-per-symbol design in 1A.1 and 1A.5 and halves the first refresh (57 calls, not 114).
  - Keep the daily `1y` fetch for every symbol, because adjusted history is rewritten after dividends and splits. Fetch `5y` on the first run.
  - Record keys: `Date, Open, High, Low, Close, Adj Close, Volume, Dividends, Stock Splits`, with `Date` as `YYYY-MM-DD`.
