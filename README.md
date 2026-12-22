# fastify-crypto-market-api

[![npm](https://img.shields.io/npm/v/fastify-crypto-market-api.svg)](https://www.npmjs.com/package/fastify-crypto-market-api)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)
[![Fastify v5](https://img.shields.io/badge/Fastify-v5-000000.svg)](https://fastify.dev/)
[![OpenAPI 3.1](https://img.shields.io/badge/OpenAPI-3.1-6BA539.svg)](https://spec.openapis.org/oas/v3.1.0)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Typed Fastify v5 REST, OpenAPI 3.1 (Swagger UI), and live WebSocket market-data server for Hyperliquid perpetuals and 10 crypto exchanges in strict TypeScript. Works out of the box against live mainnet market data with zero API keys.

Built on the [Siebly](https://siebly.io) TypeScript SDK suite ([siebly.com](https://siebly.com) | [docs.siebly.com](https://docs.siebly.com/) | [Hyperliquid SDK docs](https://docs.siebly.com/hyperliquid/)), so every REST request and WebSocket subscription uses typed exchange SDK clients with zero hardcoded exchange URLs.

## Architecture

```text
HTTP / WebSocket clients
        |
        v
+---------------------------------------------------------------+
| Fastify v5 Server (src/server.ts)                             |
|  - OpenAPI 3.1 (/openapi.json) + Swagger UI (/docs)           |
|  - Strict input validation (src/validation.ts -> HTTP 400)    |
|  - Order book imbalance, spread & funding analytics routes    |
|  - Optional CORS (--cors / buildServer({ cors: true }))       |
|  - Live Hyperliquid WebSocket (/ws/hyperliquid/mids)          |
+---------------------------------------------------------------+
        |
        v
+---------------------------------------------------------------+
| Lazy Per-Exchange Client Cache (src/clients.ts)               |
|  - Reuses one public Siebly SDK client per exchange           |
|  - Exposes warm cache count via GET /health                   |
+---------------------------------------------------------------+
        |
        v
  10 Active Siebly TypeScript SDKs (live mainnet, zero keys)
  @siebly/hyperliquid-api, binance, bybit-api, okx-api,
  bitget-api, kucoin-api, gateio-api, coinbase-api,
  @siebly/kraken-api, @siebly/htx-api
```

## Quickstart

```bash
git clone https://github.com/harbourlark/fastify-crypto-market-api.git
cd fastify-crypto-market-api
npm install
npm run build
npm start -- --port 3000 --cors
```

Run the zero-network unit + Fastify `app.inject()` test suite or the 16-check live mainnet smoke suite:

```bash
npm test
npm run smoke
```

Once running, open:

- Swagger UI: `http://127.0.0.1:3000/docs`
- OpenAPI 3.1 JSON: `http://127.0.0.1:3000/openapi.json`
- Health check: `http://127.0.0.1:3000/health`

## CLI Options

```text
fastify-crypto-market-api [options]

  --port <number>   Port to listen on (default: PORT env or 3000)
  --host <address>  Host interface to bind (default: HOST env or 127.0.0.1)
  --cors            Enable permissive CORS headers (GET, OPTIONS)
  -v, --version     Show package version
  -h, --help        Show help message
```

## Programmatic Usage

```ts
import { buildServer, comparePrices, fetchHyperliquidPerps } from 'fastify-crypto-market-api';
import { summariseCrossExchangeSpread, rankHyperliquidFundingExtremes } from 'fastify-crypto-market-api/analytics';

const app = await buildServer({ logger: true, cors: true });
await app.listen({ port: 3000, host: '127.0.0.1' });

// Or call the typed market-data helpers directly:
const btc = await comparePrices('BTC', ['hyperliquid', 'binance', 'coinbase']);
const perps = await fetchHyperliquidPerps(['BTC', 'ETH', 'SOL', 'HYPE']);
const summary = summariseCrossExchangeSpread(btc);
const extremes = rankHyperliquidFundingExtremes(perps, 3);
console.log(summary.arbitrageEdgeBps, extremes.highestPositive[0]?.coin);
```

## REST & WebSocket Endpoints

| Method | Path | Query / Params | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | none | Health check, exchange count, and warm `cachedClients` count |
| `GET` | `/openapi.json` | none | Generated OpenAPI 3.1 JSON specification |
| `GET` | `/docs` | none | Interactive Swagger UI |
| `GET` | `/api/exchanges` | none | List all 10 supported exchanges and their Siebly SDK packages |
| `GET` | `/api/prices/:symbol` | `?exchanges=hyperliquid,binance` | Live bid/ask/mid comparison and cross-exchange spread (bps) |
| `GET` | `/api/orderbook/:exchange/:symbol` | `?depth=10` (1-50) | Normalised L2 order book depth, spread, and USD top-of-book depth |
| `GET` | `/api/hyperliquid/funding` | `?coins=BTC,ETH,SOL,HYPE&limit=20` | Hyperliquid perpetual funding rates, annualised APR, mark price, OI |
| `GET` | `/api/hyperliquid/book/:coin` | `?depth=10` (1-50) | Hyperliquid perpetual L2 order book |
| `GET` | `/api/hyperliquid/candles/:coin` | `?interval=1h&limit=24` | Hyperliquid OHLCV candles (1-500) |
| `GET` | `/api/hyperliquid/account/:address` | 42-char `0x` EVM address | Read-only Hyperliquid clearinghouse margin summary and positions |
| `GET` | `/api/analytics/imbalance/:exchange/:symbol` | `?depth=10` (1-50) | Order book USD depth imbalance, weighted mid-price, and pressure signal |
| `GET` | `/api/analytics/spread/:symbol` | `?exchanges=hyperliquid,binance` | Cross-exchange spread summary, arbitrage edge (bps), and median deviations |
| `GET` | `/api/analytics/hyperliquid/funding-extremes` | `?coins=...&limit=10` (1-50) | Highest positive and most negative Hyperliquid perpetual funding APR markets |
| `WS` | `/ws/hyperliquid/mids` | `?coins=BTC,ETH,SOL,HYPE` | Live Hyperliquid `allMids` WebSocket price feed |

Invalid exchange IDs, malformed symbols, out-of-range limits, unsupported candle intervals, and invalid EVM addresses return structured HTTP `400` JSON responses (`{ "error": "..." }`).

## Supported Exchanges (All 10 Active Siebly SDKs)

| Exchange | ID | SDK Package | GitHub | Docs |
| --- | --- | --- | --- | --- |
| Hyperliquid | `hyperliquid` | [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/) |
| Binance | `binance` | [`binance`](https://www.npmjs.com/package/binance) | [sieblyio/binance](https://github.com/sieblyio/binance) | [docs.siebly.com/binance/](https://docs.siebly.com/binance/) |
| Bybit | `bybit` | [`bybit-api`](https://www.npmjs.com/package/bybit-api) | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit/](https://docs.siebly.com/bybit/) |
| OKX | `okx` | [`okx-api`](https://www.npmjs.com/package/okx-api) | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | `bitget` | [`bitget-api`](https://www.npmjs.com/package/bitget-api) | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget/](https://docs.siebly.com/bitget/) |
| KuCoin | `kucoin` | [`kucoin-api`](https://www.npmjs.com/package/kucoin-api) | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin/](https://docs.siebly.com/kucoin/) |
| Gate.io | `gateio` | [`gateio-api`](https://www.npmjs.com/package/gateio-api) | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | `coinbase` | [`coinbase-api`](https://www.npmjs.com/package/coinbase-api) | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase/](https://docs.siebly.com/coinbase/) |
| Kraken | `kraken` | [`@siebly/kraken-api`](https://www.npmjs.com/package/@siebly/kraken-api) | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | `htx` | [`@siebly/htx-api`](https://www.npmjs.com/package/@siebly/htx-api) | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Security & API Key Hygiene

All built-in routes are strictly read-only and require zero API keys. If you extend this server with authenticated exchange endpoints:

- Enforce **strict IP whitelists** on every exchange API key.
- Grant **only the minimum permissions** needed for your use case (never enable withdrawal permissions on trading or market-data keys).
- For Hyperliquid, use a dedicated **Hyperliquid API wallet** authorised for trading only, never your main wallet private key.
- Keep secrets in environment variables or a secret manager, never committed to source control.

See [SECURITY.md](./SECURITY.md) for vulnerability reporting and hardening guidance.

## Troubleshooting

- **One exchange times out during `/api/prices/:symbol`**: `comparePrices` uses `Promise.allSettled` with a 10-second per-exchange timeout, so healthy exchanges still return in `tickers` while any failing venue is listed in `errors`.
- **Empty WebSocket updates on `/ws/hyperliquid/mids`**: Check that your `coins` query uses valid Hyperliquid perpetual coin symbols (for example `BTC,ETH,SOL,HYPE`). Invalid symbols close the socket with code `1008`.
- **Need to reset cached SDK clients in tests**: Import and call `clearClientCache()` from `fastify-crypto-market-api`.

## Related Projects

- [hyperliquid-api-mcp](https://github.com/harbourlark/hyperliquid-api-mcp) - MCP server for Hyperliquid perpetuals and spot markets
- [crypto-exchange-mcp-server](https://github.com/harbourlark/crypto-exchange-mcp-server) - Multi-exchange MCP server across all 10 Siebly SDKs
- [hono-crypto-market-api](https://github.com/harbourlark/hono-crypto-market-api) - Edge-ready Hono REST & SSE market-data API
- [nestjs-crypto-exchange](https://github.com/harbourlark/nestjs-crypto-exchange) - NestJS 11 DI module for Hyperliquid and 10 exchanges
- [nextjs-crypto-dashboard](https://github.com/harbourlark/nextjs-crypto-dashboard) - Next.js 15 App Router live market dashboard

## Licence

MIT
