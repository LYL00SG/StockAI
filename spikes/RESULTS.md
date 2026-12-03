# Spike results

## S1: OpenCode Go endpoint

**Status: not run by Engineer B.** Engineer A holds the Go key, so Engineer A runs `spikes/s1-go.ts` (0B.1) and records `S1=go` or `S1=template` here.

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

Owned by Track A (`scripts/label-sanity.ts`, 1A.7). Not yet run.
