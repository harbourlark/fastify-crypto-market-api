# Contributing

Contributions that keep the server lightweight, strictly typed, and idiomatic to Fastify v5 and the Siebly SDKs are welcome.

## Development Workflow

```bash
npm install
npm run typecheck
npm run build
npm run smoke
```

## Guidelines

- Keep all exchange REST and WebSocket transport inside the official [Siebly](https://siebly.io) SDKs ([docs.siebly.com](https://docs.siebly.com/)). Do not hardcode exchange API or WebSocket URLs.
- Reuse the lazy per-exchange client cache in `src/clients.ts` instead of instantiating new SDK clients per request.
- Validate all user-supplied route and query parameters through `src/validation.ts` so bad input returns structured HTTP `400` errors.
- Keep all 10 active Siebly exchanges supported cleanly when adding cross-exchange endpoints.
- Verify `npm run typecheck && npm run build && npm run smoke` passes before opening a pull request.
