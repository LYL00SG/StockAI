# Spike results

## S1: OpenCode Go endpoint

**Decision: `S1=go`.** Run by Engineer A (key owner) on Windows, Node v24.16.0, 2026-12-03, with `npx tsx spikes/s1-go.ts`.

- **Endpoint that works:** `https://opencode.ai/inference/go/openai/v1/chat/completions`, via the `openai` SDK with `baseURL: 'https://opencode.ai/inference/go/openai/v1'`. The `/zen/go/...` path was not needed.
- **Model:** `deepseek-v4.1-flash`.
- **Headers sent:** `User-Agent: stockai/0.1.0` and `x-opencode-session: ses_stockai_spike`. The server accepted both, so a custom `ses_...` string works.
- **Result:** one batched 25-stock call returned valid JSON for 25/25 tickers on the first attempt (parsed, one entry per ticker, each text at most 200 chars). No 401/403, so the Regions setting is on.
- **Latency:** **25–36 s** for the 25-item batch (two runs, both 25/25). The reasoning model is slow, so the writer's timeout must be well above that: use **120 s** instead of the plan's 60 s. The first refresh is still bounded by Yahoo, not by this call.
- **Quality note for the prompt (1A.4):** the replies mostly restated the raw numbers ("close 100, SMA50 98, SMA200 95...") instead of plain language. The real prompt must say "no raw numbers, no jargon, explain what it means for a casual trader in one sentence".
- **Not checked:** whether the Go terms allow this use (PRD R1, an email to OpenCode support) and the real free-tier or plan limits.

## S2: Yahoo MCP data (`mcp-yahoo-finance` 0.2.0)

**Decision: `S2=adopt 0.2.0`.** Run on macOS (Darwin), Node v26.14.0, uvx 0.13.12, on 2026-12-03 with `npx tsx spikes/s2-yahoo.ts`.

### Bar counts (`period:'5y'`, `interval:'1d'`)

| Symbol | Bars | First | Last |
|---|---|---|---|
| AAPL | 1254 | 2021-12-03 | 2026-12-02 |
| MSFT | 1254 | 2021-12-03 | 2026-12-02 |
| 1155.KL | 1224 | 2021-12-06 | 2026-12-03 |
| 5347.KL | 1224 | 2021-12-06 | 2026-12-03 |
| ^GSPC | 1254 | 2021-12-03 | 2026-12-02 |
| ^KLSE | 1224 | 2021-12-06 | 2026-12-03 |

All six are well above the 750-bar threshold, and the `.KL` tickers and both indexes work. No capping of `period`, so there is no need for the `yfmcp` fallback.

### Exact record keys (Track A's adapter builds from these)

- **Date format:** `Date` is a plain `YYYY-MM-DD` string.
- **`adjusted:true` record:** `Date, Open, High, Low, Close, Volume, Dividends, Stock Splits`. Here `Close` is the adjusted close, and `Open/High/Low` are adjusted too.
- **`adjusted:false` record:** `Date, Open, High, Low, Close, Adj Close, Volume, Dividends, Stock Splits`. Here `Open/High/Low/Close` are raw, and **`Adj Close` is the adjusted close**.
- **Response envelope:** `{symbol, period, interval, adjusted, prices:[...]}`, read from `structuredContent`.
- **Number types:** prices are floats (e.g. `161.83999633789062`), volume is an integer.

### Finding that changes the plan: one call per symbol is enough

The plan (1A.1, 1A.5 and the "two Yahoo calls" note) assumes two calls per symbol, one adjusted and one raw. The raw response already carries `Adj Close`.

- **Check:** for AAPL, `Adj Close` in the raw response equals `Close` in the adjusted response on all 1254 dates. The largest difference is 9e-5, which is float noise, and the dates are identical.
- **Suggested adapter mapping:** call `adjusted:false` only and map `close = Close`, `adjClose = Adj Close`. Raw `open/high/low` come with it.
- **What this saves:** about half of the 114 calls on the first refresh (57 instead), which also eases the rate-limit risk.
- **Adjusted history is rewritten after dividends and splits.** So the incremental `5d` raw fetch is not enough to keep `adjClose` correct. Fetch `1y` for every symbol on each refresh, which covers both columns in one call. Fetching `5y` on the first run is still needed.
- **Decision for Engineer A:** whether to adopt the single-call mapping in 1A.1/1A.5. B has not changed any contract.

### `get_rich_quote` (1155.KL)

- **Keys:** `symbol, currentPrice, previousClose, absoluteChange, percentChange, open, dayHigh, dayLow, volume, marketStatus, currency, exchange, timestamp, source`.
- **No sector:** it is not in the quote. Decision rule applies: **store sectors in the curated seed list**, which the plan already does (O3 settled).
- **`marketStatus`** was `REGULAR` at fetch time and `exchange` was `KLS`.

### Partial bars (supports the `lastCompletedDate` design)

The `.KL` series already held a bar dated 2026-12-03 while `marketStatus` was `REGULAR`. In other words, the newest bar can be a **partial, still-forming session**. Labelling must drop it until the market is past `closeLocal`, as `lastCompletedDate` does.

### Environment notes

- `uv` was not installed on this Mac. It was installed with `brew install uv`.
- First connect downloads 47 Python packages (numpy, pandas, lxml, etc.) and took well under the 120 s timeout.
- The MCP client SDK 2.4.0 works as the plan describes: `Client` from `@modelcontextprotocol/client`, `StdioClientTransport` and `getDefaultEnvironment` from `@modelcontextprotocol/client/stdio`. `connect(transport, {timeout})` and `callTool(params, {timeout})` both accept a `timeout` in ms.
- The server exposes 21 tools, including `get_historical_stock_prices` and `get_rich_quote`.

### Fixtures saved

`fixtures/yahoo/<symbol>-<adj|raw>.json` for all six symbols (`^` becomes `_`), plus `1155.KL-quote.json` and `_summary.json`.

## S3: label sanity

**Result: FAIL on 2 of 3 checks. Thresholds were NOT tuned (user decision: sanity check only; full sweep deferred).** Run by Engineer A on 2026-12-03 with `npx tsx scripts/label-sanity.ts`: 54 stocks with enough history (the 55th is a recent listing), last ~2 years replayed, 27,051 observations.

| Check | Result | Value |
|---|---|---|
| Median label run ≥ 10 trading days | **FAIL** | 5 days |
| No label above 70% of observations | PASS | buy 42.9%, hold 35.4%, sell 21.7% |
| Avg 20-day forward return: buy ≥ hold and sell | **FAIL** | buy 1.20%, hold 1.10%, sell 2.40% |

What this means:
- **Labels flip too often** even with the hysteresis band: the typical label lasts about a week, but the PRD targets weeks to months. A casual trader would see churn.
- **Buy has not beaten sell** over this window. Two years is one market regime, so this is a warning, not proof the rule is wrong.
- **Architecture decision rule for S3** says to fall back to the simple trend rule (buy if price > 50-day > 200-day average, sell if the reverse). Not done yet: it needs the user's call because it changes the shipped rule.
- Flat or noisy series tend toward `sell` because ties and tiny dips count as bearish (`close > sma50` and `sma50 > sma200` are strict comparisons). Worth a look in the threshold sweep.
