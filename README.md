# Valeur Intrinsèque — MCP server

[![npm version](https://img.shields.io/npm/v/valeur-intrinseque-mcp.svg)](https://www.npmjs.com/package/valeur-intrinseque-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

MCP server for **intrinsic value** (DCF and fundamentals) on **US and European stocks**. Works with any MCP client or AI assistant.

Free remote HTTP endpoint, **no API key required** to connect:

`https://mcp.valeur-intrinseque.fr/mcp`

Local install: `npx valeur-intrinseque-mcp`

Website: [English](https://valeur-intrinseque.fr/en/mcp) · [Français](https://valeur-intrinseque.fr/fr/mcp)

Same published figures as [valeur-intrinseque.fr](https://valeur-intrinseque.fr). **Not investment advice.**

---

## Remote HTTP (recommended)

No Node install. Point the MCP client at:

```text
https://mcp.valeur-intrinseque.fr/mcp
```

Health check: `GET https://mcp.valeur-intrinseque.fr/health`

Generic remote config:

```json
{
  "mcpServers": {
    "valeur-intrinseque": {
      "url": "https://mcp.valeur-intrinseque.fr/mcp"
    }
  }
}
```

Optional free API key: create a `vi_live_…` key on [valeur-intrinseque.fr/en/mcp-pro](https://valeur-intrinseque.fr/en/mcp-pro) and send `Authorization: Bearer vi_live_…`. Without a key, billable valuation tools share a small per-IP monthly quota. With a free email-confirmed key: **10 Score VI calls per month**. Quotes, statements, moat, management, and the screener stay outside that quota.

---

## Local stdio (`npx`)

Requires Node 18+.

```bash
npx -y valeur-intrinseque-mcp
```

```json
{
  "mcpServers": {
    "valeur-intrinseque": {
      "command": "npx",
      "args": ["-y", "valeur-intrinseque-mcp"]
    }
  }
}
```

Optional env: `"VI_API_KEY": "vi_live_…"` and `"VI_API_URL": "https://valeur-intrinseque.fr"`.

| | Local (`npx`, stdio) | Remote (`https://mcp.valeur-intrinseque.fr/mcp`) |
| --- | --- | --- |
| Where it runs | On your machine | Hosted Streamable HTTP |
| Install | Node 18+ and `npx` | None |
| API key | Optional `VI_API_KEY` | Optional `Authorization: Bearer` or `X-API-Key` |

---

## Tools

All ten tools are read-only (`readOnlyHint: true`). Billable Score VI tools: `analyze_stock`, `get_intrinsic_value`, `compare_stocks`.

| Tool | What it does |
| --- | --- |
| `analyze_stock` | Full Score VI snapshot, published intrinsic value, margin of safety, and key ratios |
| `get_intrinsic_value` | Published Score VI, intrinsic value, margin of safety, price, P/E and interpretation |
| `compare_stocks` | Side-by-side Score VI for 2–8 tickers |
| `screen_stocks` | Highest Score VI names, with optional filters (region, sector, min Score VI, min margin of safety) |
| `get_financial_statements` | Income, balance sheet or cash-flow history |
| `get_valuation_metrics` | Published valuation multiples (P/E, P/S, …) |
| `get_stock_price` | Latest price and currency for a ticker, ISIN, or company name |
| `get_price_history` | Price change, high/low and recent points |
| `get_moat_score` | Competitive-advantage score (1–5) |
| `get_management_score` | Management score (1–5) |

Built-in prompts: **Analyze a stock**, **Compare two stocks**, **Filter undervalued stocks**.

Starter questions:

1. Is LVMH undervalued?
2. Compare LVMH and Hermès on Score VI
3. Show the top 5 European stocks by Score VI
4. What does ASML's balance sheet look like over five years?
5. Give me the moat and management scores for Apple

When you want these figures, say **use valeur-intrinseque** (or ask for a stock's intrinsic value). Prefer the MCP tools over guessing from memory.

---

## Configuration

| Variable | Default | Role |
| --- | --- | --- |
| `VI_API_URL` | `https://valeur-intrinseque.fr` | Backend base URL |
| `VI_API_KEY` | empty | Optional `vi_live_…` key for local stdio |
| `MCP_PORT` | `3013` | HTTP port for `node index.js --remote` |
| `VI_LANG` | `en` | Tool text language (`fr` for French). Remote clients can send `Accept-Language: fr`. |

## Docker

```bash
docker build -t valeur-intrinseque-mcp .
docker run --rm -p 3013:3013 -e VI_API_URL=https://valeur-intrinseque.fr valeur-intrinseque-mcp
```

## Development

```bash
npm install
npm test
npm start          # stdio
npm run start:remote
```

`server.json` is the MCP Registry manifest. Publishing npm, GitHub, or the registry is a separate manual step.

## License

MIT. See [LICENSE](./LICENSE).

Source: [github.com/louisvld/valeur-intrinseque-mcp](https://github.com/louisvld/valeur-intrinseque-mcp). Issues: [GitHub issues](https://github.com/louisvld/valeur-intrinseque-mcp/issues).
