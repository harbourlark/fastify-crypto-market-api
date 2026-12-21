# Changelog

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
