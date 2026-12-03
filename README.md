# StockAI

A calm, personal stock assistant for one casual trader. It turns a busy stock screen into a short list: each stock gets one buy / hold / sell label and one plain-language reason. From a budget, a risk level and a market it suggests a portfolio that never goes over the budget. A journal then shows whether following the advice paid off.

> Educational tool, not licensed financial advice.

Product requirements are in [PRD.md](PRD.md) and the technical decisions are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

You need Node 22 or newer, and [`uv`](https://docs.astral.sh/uv/) (it runs the Yahoo Finance MCP server).

```bash
npm install
npm run db:seed   # creates data/stockai.db with the curated US and Bursa lists
npm run dev       # http://127.0.0.1:3000
```

The app binds to `127.0.0.1` only. There is no login, so do not expose it to your network.

### First run

1. Copy `.env.example` to `.env.local` (it is gitignored). On Windows PowerShell: `Copy-Item .env.example .env.local`.
2. Put your OpenCode Go key in `OPENCODE_GO_API_KEY`, with no quotes. It stays on the server and is never sent to the browser. Leave `STOCKAI_DB_PATH` empty to use `data/stockai.db`.
3. No key, or no wish to use the AI? Set `STOCKAI_AI_ENABLED=false` and the app shows fixed-text reasons instead.
4. Open http://127.0.0.1:3000. The first open fetches about 5 years of prices for 57 symbols and writes the reasons, which takes a couple of minutes (the first `uvx` run also downloads the Yahoo server). Later opens skip the price fetch until the next market close.

DeepSeek V4.1 Flash only works after the OpenCode account owner turns on **Settings, Privacy, Regions: Global** in the OpenCode console.

Shell commands in this README use bash syntax. On Windows, run them in Git Bash, or translate `VAR=x cmd` to `$env:VAR='x'; cmd` in PowerShell.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on 127.0.0.1:3000 |
| `npm run build` then `npm start` | Production build and server |
| `npm test` | Unit and integration tests (Vitest) |
| `npm run typecheck` / `npm run lint` | Type and lint checks |
| `npm run db:seed` | Seed or re-seed the stock lists (safe to run again) |
| `npm run mcp` | Start StockAI's own MCP server on stdio |

## Developing without live data

`scripts/seed-fake.ts` builds a throwaway database from the real fixtures in `fixtures/yahoo/` plus clearly fake data for the other stocks. It refuses to write to any file whose name does not contain `fake`.

```bash
STOCKAI_DB_PATH=data/fake.db npx tsx scripts/seed-fake.ts
STOCKAI_DB_PATH=data/fake.db npm run dev
```

## Ask StockAI from Claude or OpenCode

StockAI ships its own MCP server, so you can ask "why is NVDA a sell?" or "what did I ignore last week?" and log trades from a chat. It only reads the local database. It never calls Yahoo or the AI, and it works even when the web app is not running.

| Tool | Use it to |
|---|---|
| `list_stocks` | See labels and reasons for a market. Filter by `label`, or pass `ticker` for the numbers behind one label |
| `get_latest_suggestion` | See the last suggested portfolio |
| `get_holdings` | See holdings, return and the index return |
| `get_journal` | See recommendations, trades and what-if returns. Pass `since` (YYYY-MM-DD) to narrow it |
| `get_metrics` | See follow-through, missed gain and the guardrail |
| `log_trade` | Record a trade. Same validation as the Journal page |

Run `npm run db:seed` once first, and open the app at least once so there is data to read.

### Claude Code

The repo already has a [`.mcp.json`](.mcp.json). Start Claude Code in this folder and approve the `stockai` server when asked, then check it with:

```bash
claude mcp list
```

### OpenCode

Add this to `opencode.json` in this folder. **Untested**: OpenCode is not installed on the development machine, so check it against the [OpenCode MCP docs](https://opencode.ai/docs/mcp-servers/).

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "stockai": {
      "type": "local",
      "command": ["npx", "tsx", "src/mcp/server.ts"],
      "enabled": true,
      "environment": { "STOCKAI_DB_PATH": "data/stockai.db" }
    }
  }
}
```

The server must start from the repo root, because it finds its migrations in `./drizzle` relative to the working directory. It writes logs to stderr only, because stdout carries the protocol.

## Data and licences

- Prices come from Yahoo Finance through the [`mcp-yahoo-finance`](https://github.com/maxscheijen/mcp-yahoo-finance) MCP server, which is for personal use only.
- Charts use [TradingView Lightweight Charts](https://www.tradingview.com/) (Apache-2.0), with the attribution link the licence asks for.
- Reasons are written by DeepSeek through OpenCode Go. Check the OpenCode terms before relying on it (see PRD risk R1).
