# fastify-crypto-market-api

Typed Fastify v5 REST, OpenAPI 3.1 (Swagger UI), and live WebSocket market data API for Hyperliquid perpetuals and 10 crypto exchanges in strict TypeScript. No API keys are needed to run or query public market data.

## Features

- **Fastify v5 + OpenAPI 3.1**: Typed JSON Schema routes with automatic `/openapi.json` spec and interactive Swagger UI at `/docs`.
- **Hyperliquid flagship routes**: Perpetual funding rates & open interest, L2 order books, OHLCV candles, read-only clearinghouse account/vault positions, and a live `/ws/hyperliquid/mids` WebSocket stream backed by [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api).
- **Cross-exchange price & order book aggregation**: Compare live bid/ask/mid prices, spreads, and normalised L2 depth across all 10 supported exchanges in parallel.
- **Zero hardcoded exchange URLs**: All transport, request formatting, and WebSocket framing are handled directly by the underlying [Siebly](https://siebly.io) TypeScript SDKs.

## Supported Exchanges (10)

| Exchange | ID | SDK Package | Docs |
| --- | --- | --- | --- |
| Hyperliquid | `hyperliquid` | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) | [Hyperliquid Docs](https://docs.siebly.com/hyperliquid/) |
| Binance | `binance` | [`binance`](https://github.com/sieblyio/binance) | [Siebly Docs](https://docs.siebly.com/) |
| Bybit | `bybit` | [`bybit-api`](https://github.com/sieblyio/bybit-api) | [Siebly Docs](https://docs.siebly.com/) |
| OKX | `okx` | [`okx-api`](https://github.com/sieblyio/okx-api) | [Siebly Docs](https://docs.siebly.com/) |
| Bitget | `bitget` | [`bitget-api`](https://github.com/sieblyio/bitget-api) | [Siebly Docs](https://docs.siebly.com/) |
| KuCoin | `kucoin` | [`kucoin-api`](https://github.com/sieblyio/kucoin-api) | [Siebly Docs](https://docs.siebly.com/) |
| Gate.io | `gateio` | [`gateio-api`](https://github.com/sieblyio/gateio-api) | [Siebly Docs](https://docs.siebly.com/) |
| Coinbase | `coinbase` | [`coinbase-api`](https://github.com/sieblyio/coinbase-api) | [Siebly Docs](https://docs.siebly.com/) |
| Kraken | `kraken` | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) | [Siebly Docs](https://docs.siebly.com/) |
| HTX | `htx` | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) | [Siebly Docs](https://docs.siebly.com/) |

For the full SDK catalogue and guides, see [siebly.com](https://siebly.com), [siebly.io](https://siebly.io), and [docs.siebly.com](https://docs.siebly.com/).

## Quick Start

```bash
git clone https://github.com/harbourlark/fastify-crypto-market-api.git
cd fastify-crypto-market-api
npm install
npm run build
npm start
```

By default the server listens on `http://127.0.0.1:3000` (override with `PORT` and `HOST`).

- Swagger UI: `http://127.0.0.1:3000/docs`
- OpenAPI 3.1 JSON: `http://127.0.0.1:3000/openapi.json`

## Live Mainnet Smoke Test

Run all 9 live HTTP and WebSocket checks against mainnet (no API keys required):

```bash
npm run smoke
```

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Service status and exchange count |
| `GET` | `/docs` | Interactive Swagger UI |
| `GET` | `/openapi.json` | OpenAPI 3.1 specification |
| `GET` | `/api/exchanges` | List all 10 supported exchanges and SDK packages |
| `GET` | `/api/prices/:symbol?exchanges=...` | Compare bid/ask/mid prices and cross-exchange spread |
| `GET` | `/api/orderbook/:exchange/:symbol?depth=10` | Normalised L2 order book for any of the 10 exchanges |
| `GET` | `/api/hyperliquid/funding?coins=BTC,ETH,SOL,HYPE` | Hyperliquid perp funding rates, APR, mark price, and open interest |
| `GET` | `/api/hyperliquid/book/:coin?depth=10` | Hyperliquid L2 perpetual order book |
| `GET` | `/api/hyperliquid/candles/:coin?interval=1h&limit=24` | Hyperliquid OHLCV candles |
| `GET` | `/api/hyperliquid/account/:address` | Read-only Hyperliquid clearinghouse summary and open positions |
| `WS` | `/ws/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE` | Live Hyperliquid `allMids` price stream |

## Example Requests

```bash
# Compare BTC across all 10 exchanges
curl -s http://127.0.0.1:3000/api/prices/BTC | jq

# Hyperliquid perp funding rates & open interest
curl -s "http://127.0.0.1:3000/api/hyperliquid/funding?coins=BTC,ETH,SOL,HYPE" | jq

# Normalised Kraken ETH order book (top 5 levels)
curl -s "http://127.0.0.1:3000/api/orderbook/kraken/ETH?depth=5" | jq
```

## Extending with Authenticated Routes

This starter only exposes public market data and read-only account endpoints, so no API keys are required. If you extend it with authenticated exchange endpoints:

- Always lock exchange API keys to strict IP whitelists.
- Grant only the minimum permissions needed for your required capabilities (never enable withdrawal permissions on trading or data keys).
- On Hyperliquid, use a dedicated API/agent wallet with scoped permissions rather than your primary wallet key.

## Licence

MIT
