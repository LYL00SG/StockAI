# Architecture: StockAI v1

Status: **proposed** · Date: 2026-12-03 · Intent: [PRD.md](PRD.md) (signed off)

## Problem & goals

A casual trader freezes in front of a busy trading screen and misses good trades (PRD §1). StockAI v1 shows them a calm short list. Each stock carries one reproducible buy/hold/sell label and one plain reason. From that list the app builds a portfolio that never goes over the budget. A journal then shows whether following the advice paid off.

Every decision below is judged against four constraints:
- one user on one laptop, with no login
- the code is written mostly by AI coding agents and reviewed by the owner, who knows neither Python nor TypeScript well
- a clean custom UI
- free market data and a cheap AI back-end, within the OpenCode Go and Yahoo terms

## Approaches considered

| | Approach | For | Against |
|---|---|---|---|
| **A** ✅ | **One TypeScript app:** Next.js for the React UI and server routes, plus SQLite. Calls the Yahoo MCP server through the official MCP TypeScript SDK. StockAI's own MCP server reuses the same core code. | One language end to end. AI agents are strongest here. A clean React UI was needed anyway. | Python and `uv` must still be installed to run the Yahoo MCP server, and the price maths are written by hand instead of using pandas. |
| B | FastAPI + pandas back-end, with a separate Vite/React front-end | pandas is nicer for time series, and the data MCP is Python | Two languages to review, and an API contract between them to keep in sync |
| C | FastAPI + HTML templates + HTMX + a chart library | One language with little JavaScript | Hard to get a polished custom look, and AI agents produce rougher UI this way |

**Chosen: A.** The UI requirement forces React regardless. Once React is in, a second back-end language only adds review burden. The maths needed is small and easy to test by hand: moving averages, RSI and volatility.

## Recommended approach

One Next.js app runs locally on `127.0.0.1`. All logic lives in a framework-free **core** module: indicators, labelling, portfolio building, the journal and metrics, and the database layer. Two thin entry points use it:

```
            ┌──────────── Next.js app (UI + server routes) ────────────┐
 browser ──▶│  refresh-on-open ─▶ core ─▶ SQLite (WAL) ◀── core ◀──────┼── StockAI MCP server (stdio)
            │       │                                                   │     ▲  read tools + log_trade
            │       ├─▶ spawns `uvx mcp-yahoo-finance` (stdio) per run  │     │
            │       └─▶ OpenCode Go · DeepSeek V4.1 Flash (1 call/market)│   OpenCode / Claude
            └──────────────────────────────────────────────────────────┘
```

**On open:**
1. The app shows yesterday's cached state immediately.
2. A single refresh starts. It is guarded by a lock so two tabs or a reload don't run it twice.
3. The refresh opens the Yahoo MCP client, fetches only the daily bars it doesn't have yet, and closes the client.
4. It recomputes labels from each market's **last completed** bar.
5. It records label changes since your last visit.
6. It asks DeepSeek for that day's reasons in one batched call per market.
7. The UI updates as each step finishes.

Nothing runs in the background, which fits the Go terms.

## Key decisions

### Stack & libraries

| Area | Choice | Alternatives considered | Why |
|---|---|---|---|
| App framework | **Next.js** (App Router), TypeScript | Vite + React with a small Node server | One package covers both UI and server routes, and it's the most familiar stack to AI agents. Reversible. |
| UI | **Tailwind + shadcn/ui** | MUI, Chakra | Calm and minimal by default. The components are copied into the repo, so they're easy to edit. |
| Charts | **TradingView lightweight-charts** for the 1M/3M/1Y chart; small hand-rolled **SVG sparklines** | Recharts, Chart.js | Purpose-built for price series and small. Its Apache-2.0 licence asks for an attribution link. |
| Database | **SQLite** through **better-sqlite3**, with the **Drizzle** ORM, in WAL mode | Prisma; Postgres | It's a single file and a single user. WAL lets the MCP server read and log trades while the app runs. better-sqlite3 ships prebuilt Windows binaries for current Node LTS. |
| Indicators | **Small hand-written pure functions** (SMA, RSI-14, returns, volatility), unit-tested | the `technicalindicators` library | It's a few dozen lines that can be fully tested, with no dependency drift. |
| Tests | **Vitest**, with property tests (fast-check) for money and budget rules | Jest | Fast and TypeScript-native. The "never over budget" rule needs property tests. |
| Market data | **`mcp-yahoo-finance`** at a pinned version, called through the **`@modelcontextprotocol/sdk`** client over stdio (`uvx`) | `narumiruna/yfinance-mcp` (fallback); calling Yahoo directly | The PRD decision. Calls go through a `MarketData` interface so the server can be swapped. |
| AI | **OpenCode Go · DeepSeek V4.1 Flash**, through an OpenAI-compatible client, with responses validated by **zod** | Console pay-as-you-go; template text only | The PRD decision. The endpoint path is unconfirmed (spike S1). |
| Own MCP server | **`@modelcontextprotocol/sdk` server, stdio**, run with `tsx` | an HTTP endpoint inside the app | OpenCode or Claude start it on demand. It works even when the web app isn't running. |

### Data model (shape only)

| Entity | Purpose |
|---|---|
| **Stock** | Ticker, market (US or Bursa), name, sector, and whether it's on your list. Seeded from the curated lists. |
| **Daily bar** | One row per stock or index per trading day, with **raw and adjusted** open, high, low, close and volume. Labels use the adjusted prices; the "what if" uses raw closes. |
| **Label snapshot** | Per stock per trade date: the label, the score, each signal's value and contribution. **Numbers only.** Drives the since-last-visit banner, the label-change recommendations and the backtest. |
| **Reason cache** | Today's AI text per stock, overwritten daily and never kept beyond today (PRD R1). |
| **Suggestion**, with its **lines** | Budget, risk level, market, fee setting and date. Each line is a stock, a weight, a fractional quantity and its cost, plus a "tracked" flag. |
| **Recommendation** | Comes either from a tracked suggestion line or from a label change on a stock you hold. Status is pending, followed, went against or ignored, and the 3-trading-day deadline is stored with it. |
| **Trade** | Date, stock, buy or sell, quantity, price and fee, optionally linked to a recommendation. Written by the app or by MCP `log_trade` through the same core function. |
| **Settings** | Fee rule per market, last-visit time per market, risk-level parameters. |

These are **calculated, not stored**:
- **Holdings:** from trades.
- **Trading calendar:** from the cached index bars (`^GSPC`, `^KLSE`), so no holiday library is needed.
- **Metrics** (follow-through, missed-gain, guardrail): from recommendations, trades and bars.

**Money** is stored in integer minor units (cents or sen). Fractional quantities use fixed precision (6 decimals) and are **always rounded down**.

**History** is fetched as about **3 years** of daily bars, more than the PRD's 1 year: the 200-day average plus a 2-year backtest need it.

### Boundaries & contracts

- **Network exposure:** the dev and production servers bind to **`127.0.0.1` only**, never to all network interfaces. Without a login, anyone on the same network could otherwise read your holdings or log trades.
- **Secrets:** the Go API key lives in `.env.local`, which is gitignored and read only on the server (never under a `NEXT_PUBLIC_` name). The StockAI MCP server never needs the key.
- **Yahoo MCP server (outbound):**
  - It's a short-lived child process, opened at the start of each refresh and closed at the end. It is never held open across Next.js hot reloads.
  - Requests are batched and rate-limited gently.
  - If it fails, the app keeps showing the cached bars and says how old they are.
- **OpenCode Go (outbound):**
  - One request per market per day carries the numbers for all ~25 stocks and gets JSON back. The request includes the user agent and `x-opencode-session` header that Go requires.
  - The response is checked against a schema. Any missing or malformed item falls back to fixed-text reasons.
  - The AI never receives your holdings or trades, only market numbers.
- **StockAI MCP server (inbound, local):**
  - It has read tools (stock list with labels and reasons, latest suggestion, holdings, journal, metrics) and one write tool, `log_trade`, which uses the app's validation.
  - It reads only SQLite and never calls Yahoo or the AI.
  - When no reason is cached for today, it returns the fixed-text reason.
  - Logs go to stderr only, because stdout carries the protocol.
- **Disclaimer:** a single shared UI element on every recommendation surface (PRD).

### Other decisions

- **Shared core with no framework imports.** Indicators, labelling, portfolio, journal, metrics and the database live in a plain TypeScript module. Next.js routes and the MCP server are thin adapters over it. This is what lets the stdio server run the exact same logic.
- **"Today" means the market's last completed session**, not the laptop's date. Opening the app at 10pm Malaysia time, while the US market is open, must not label from a half-finished bar. Caches are keyed by market and trade date.
- **Labelling rule:** a transparent score over 4 signals:
  - trend: price vs. the 50-day and 200-day averages
  - momentum: 3-month return
  - RSI-14
  - volatility

  Thresholds map the score to buy, hold or sell, with **hysteresis** (a buffer) so labels don't flip every day. The thresholds are set by spike S3. Each signal's contribution is passed to the AI, so the reason explains the actual rule.
- **Portfolio builder:**
  - It's deterministic and starts with only the Buy-labelled stocks.
  - It filters them by the risk level's volatility cap.
  - It assigns weights up to the cap per stock, sets aside the risk level's cash amount, subtracts fees, and rounds quantities down.
  - Total ≤ budget is the property test for PRD story 1.
- **Sector concentration** is computed from Stock.sector, for both the suggestion and your holdings.
- **Build vs. buy:** the indicators, portfolio and metrics are built in-house because they're small and need to be checked. Market data (MCP) and the language model are bought.

## Missing pieces

- **Curated stock lists:** about 25 US and about 25 Bursa tickers, each with a sector (PRD O2).
- **Default risk-level parameters** as seed data (PRD O1, with the proposed values from PRD §5).
- **A Yahoo MCP adapter** that turns the server's JSON into raw and adjusted bars and quotes behind the `MarketData` interface.
- **A Go client:** endpoint, headers, the batched prompt, the response schema and the fixed-text fallback.
- **A trading-calendar helper** built from the index bars, used for the 3-day and 20-day windows.
- **A single-flight refresh** with a progress state the UI can show.
- **A local launch setup:** one command that starts the app on `127.0.0.1`, plus an example MCP config entry for OpenCode and Claude.

## Spikes & experiments

Run these before building any UI, in this order:

**S1: OpenCode Go endpoint** (PRD R2)
- Question: can a plain Node script get DeepSeek V4.1 Flash responses through Go, and in what request format?
- Spike: a script sends one batched 25-stock prompt asking for JSON. It tries `https://opencode.ai/zen/go/v1/chat/completions` and the `/inference/go` base, with the required user agent and `x-opencode-session` header. Timebox: 2 hours.
- Decision rule:
  - If valid JSON comes back for 25 items, **go with Go**.
  - If it's blocked or unreliable, **you choose** between Console pay-as-you-go (the confirmed `/inference/openai/v1/chat/completions` path) and fixed-text reasons only.
- Separately, ask OpenCode support whether this use is allowed (PRD R1). That's an email, not a spike.

**S2: Yahoo MCP data** (PRD R3, O3)
- Question: does `mcp-yahoo-finance`, called from the TypeScript MCP client over stdio on Windows, return what we need? That is:
  - 3+ years of daily bars, both raw and adjusted, for US tickers, `.KL` tickers, `^GSPC` and `^KLSE`
  - a sector for `.KL` tickers from `get_rich_quote`
- Spike: a script fetches 3 US and 3 Bursa tickers plus both indexes. Timebox: 2 hours.
- Decision rule:
  - If everything works, **adopt it** at a pinned version.
  - If the history or `period` length is capped, **try `narumiruna/yfinance-mcp`**.
  - If there's no sector for `.KL`, **store sectors in the curated list**.

**S3: Label rule backtest**
- Question: does the 4-signal score produce stable, meaningful labels over a horizon of weeks to months?
- Spike: run the scoring over 2 years of both lists' bars (from S2) and sweep the thresholds. Timebox: half a day.
- Decision rule: **adopt the score** if all three of these hold; otherwise **fall back to the simple trend rule** (buy if price > 50-day > 200-day average, sell if the reverse):
  - the median label lasts at least 10 trading days
  - no single label covers more than about 70% of observations
  - stocks labelled buy have average 20-day forward returns at least as high as those labelled hold or sell

## Open questions

| Question | What settles it |
|---|---|
| Do the Go terms allow this app's use, including today-only reason caching? | OpenCode support's reply. Until then, AI text is kept for today only. |
| Exact label thresholds and hysteresis width | Spike S3 |
| Final curated stock lists and sectors | Choosing them (PRD O2), plus spike S2 for whether sector data is available |
| Risk-level parameter values | The 2-week baseline in the PRD (O1). The proposed values are used until then. |
| Next.js production mode vs. dev mode for daily use | Decide when packaging the launch command. It's cheap to reverse. |
