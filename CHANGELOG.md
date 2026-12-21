# Changelog

## 0.2.0 (2026-12-21)

- Added pure zero-network market analytics module (`src/analytics.ts`, subpath export `fastify-crypto-market-api/analytics`):
  - `computeOrderBookImbalance` (top-N bid/ask USD depth, imbalance ratio, weighted mid-price, pressure signal)
  - `summariseCrossExchangeSpread` (cheapest ask, richest bid, arbitrage edge in bps, median mid-price, per-venue deviation bps)
  - `rankHyperliquidFundingExtremes` (highest positive and most negative annualised funding APR perpetuals, mean/median APR, total open interest)
- Added three typed Fastify v5 OpenAPI 3.1 analytics routes under the `Analytics` Swagger tag:
  - `GET /api/analytics/imbalance/:exchange/:symbol?depth=10`
  - `GET /api/analytics/spread/:symbol?exchanges=...`
  - `GET /api/analytics/hyperliquid/funding-extremes?coins=...&limit=10`
- Added zero-network `node:test` unit and Fastify `app.inject()` integration suite (`npm test`), wired into `prepublishOnly` and GitHub Actions CI (Node 20 and 22).
- Expanded live mainnet smoke verification from 13 to 16 checks across all 10 active Siebly SDKs.

All notable changes to `fastify-crypto-market-api` are documented in this file.

## [0.1.1] - 2026-12-21

### Added
- Lazy per-exchange public Siebly REST client cache (`src/clients.ts`: `getPublicClient`, `getHyperliquidClient`, `publicClientCacheSize`, `clearClientCache`) exposed via `cachedClients` on `GET /health`.
- Strict input validation and deduplication (`src/validation.ts`: `ValidationError`, `validateSymbol`, `validateExchangeId`, `dedupeExchanges`, `parseStrictExchanges`, `parseStrictCoins`, `validateIntegerRange`, `validateCandleInterval`, `validateEvmAddress`) with automatic HTTP `400` JSON error mapping.
- Optional `cors` flag on `buildServer({ cors: true })` and hardened CLI (`--port`, `--host`, `--cors`, `--help`, `--version`, exit code 2 on invalid flags, `realpathSync` entrypoint guard).
- Expanded 13-check live mainnet zero-key smoke suite (`npm run smoke`) covering all 10 exchanges, warm client cache reuse, validation errors, CORS preflight, CLI flags, and live Hyperliquid WebSocket streaming.
- `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and expanded `README.md` with architecture diagram, endpoint reference, all 10 active Siebly SDKs, and API key hygiene guidance.

## [0.1.0] - 2026-12-20

### Added
- Initial Fastify v5 OpenAPI 3.1, Swagger UI, and WebSocket market-data server covering Hyperliquid perpetuals and 10 crypto exchanges via the Siebly TypeScript SDKs.
