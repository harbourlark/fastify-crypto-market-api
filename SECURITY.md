# Security Policy

## Supported Versions

The latest `0.1.x` release on `main` receives security fixes.

## Read-Only Default

`fastify-crypto-market-api` ships with read-only public market-data routes and requires no exchange API keys or wallet private keys to run.

## Guidance When Extending with Authenticated Routes

If you fork or extend this server with private exchange endpoints:

1. **Strict IP whitelists**: Lock every exchange API key to the exact static outbound IP address(es) of your server.
2. **Minimum permissions**: Grant only the permissions strictly required (for example read-only or trade-only). Never enable withdrawal permissions on server keys.
3. **Hyperliquid API wallets**: Use a dedicated Hyperliquid API wallet with trading-only authorisation rather than your main wallet private key.
4. **Network exposure**: Bind to `127.0.0.1` by default, place a reverse proxy with TLS and rate limiting in front of public deployments, and restrict CORS origins in production instead of using `--cors` wildcard headers.

## Reporting a Vulnerability

Please open a private security advisory on GitHub or contact the maintainer through the repository issue tracker without publishing exploit details publicly before a fix is available.
