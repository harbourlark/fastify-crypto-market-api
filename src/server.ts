import Fastify, { type FastifyInstance } from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import websocket from '@fastify/websocket';
import {
  WebsocketClient,
  type DefaultLogger,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCrossExchangeSpread,
} from './analytics.js';
import { publicClientCacheSize } from './clients.js';
import {
  EXCHANGE_INFOS,
  comparePrices,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
} from './exchanges.js';
import { ALL_EXCHANGES, VALID_CANDLE_INTERVALS, type MidPriceUpdate } from './types.js';
import {
  ValidationError,
  parseStrictCoins,
  parseStrictExchanges,
  validateCandleInterval,
  validateEvmAddress,
  validateExchangeId,
  validateIntegerRange,
  validateSymbol,
} from './validation.js';

export interface BuildServerOptions {
  logger?: boolean;
  cors?: boolean;
}

const quietWsLogger: DefaultLogger = {
  trace: () => undefined,
  info: () => undefined,
  error: () => undefined,
};

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  if (options.cors) {
    app.addHook('onRequest', async (request, reply) => {
      reply.header('Access-Control-Allow-Origin', '*');
      reply.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
      reply.header('Access-Control-Allow-Headers', 'Content-Type');
      if (request.method === 'OPTIONS') {
        return reply.code(204).send();
      }
    });
  }

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof ValidationError) {
      return reply.code(400).send({ error: err.message });
    }
    const statusCode =
      typeof (err as { statusCode?: unknown }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message = err instanceof Error ? err.message : String(err);
    return reply.code(statusCode).send({ error: message });
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Fastify Crypto Market API',
        description:
          'Typed Fastify v5 REST, OpenAPI 3.1, and WebSocket market data API for Hyperliquid perpetuals and 10 crypto exchanges.',
        version: '0.2.0',
      },
      tags: [
        { name: 'System', description: 'Health and supported exchange catalogue' },
        { name: 'Cross-Exchange', description: 'Multi-exchange price comparison and L2 order books' },
        {
          name: 'Hyperliquid',
          description: 'Hyperliquid perpetuals funding, order books, candles, accounts, and live streams',
        },
        {
          name: 'Analytics',
          description: 'Order book imbalance, cross-exchange spread analytics, and Hyperliquid funding extremes',
        },
      ],
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
    },
  });

  await app.register(websocket);

  app.get(
    '/health',
    {
      schema: {
        tags: ['System'],
        summary: 'Service health check and warm Siebly SDK client cache count',
        response: {
          200: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              exchanges: { type: 'integer' },
              cachedClients: { type: 'integer' },
              timestamp: { type: 'string' },
            },
          },
        },
      },
    },
    async () => ({
      status: 'ok',
      exchanges: ALL_EXCHANGES.length,
      cachedClients: publicClientCacheSize(),
      timestamp: new Date().toISOString(),
    }),
  );

  app.get(
    '/openapi.json',
    {
      schema: {
        hide: true,
      },
    },
    async () => app.swagger(),
  );

  app.get(
    '/api/exchanges',
    {
      schema: {
        tags: ['System'],
        summary: 'List all 10 supported exchanges and their Siebly SDK packages',
      },
    },
    async () => ({
      count: EXCHANGE_INFOS.length,
      exchanges: EXCHANGE_INFOS,
    }),
  );

  app.get<{
    Params: { symbol: string };
    Querystring: { exchanges?: string };
  }>(
    '/api/prices/:symbol',
    {
      schema: {
        tags: ['Cross-Exchange'],
        summary: 'Compare live bid/ask/mid prices and spreads across up to 10 exchanges',
        params: {
          type: 'object',
          required: ['symbol'],
          properties: {
            symbol: { type: 'string', description: 'Base asset symbol, e.g. BTC, ETH, SOL, HYPE' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            exchanges: {
              type: 'string',
              description: 'Optional comma-separated exchange IDs (defaults to all 10)',
            },
          },
        },
      },
    },
    async (request) => {
      const symbol = validateSymbol(request.params.symbol);
      const exchanges = parseStrictExchanges(request.query.exchanges);
      return comparePrices(symbol, exchanges);
    },
  );

  app.get<{
    Params: { exchange: string; symbol: string };
    Querystring: { depth?: number };
  }>(
    '/api/orderbook/:exchange/:symbol',
    {
      schema: {
        tags: ['Cross-Exchange'],
        summary: 'Fetch normalised L2 order book depth from any of the 10 exchanges',
        params: {
          type: 'object',
          required: ['exchange', 'symbol'],
          properties: {
            exchange: { type: 'string', enum: [...ALL_EXCHANGES] },
            symbol: { type: 'string' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            depth: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
          },
        },
      },
    },
    async (request) => {
      const exchange = validateExchangeId(request.params.exchange);
      const symbol = validateSymbol(request.params.symbol);
      const depth = validateIntegerRange(request.query.depth ?? 10, 1, 50, 'depth');
      return fetchOrderBook(exchange, symbol, depth);
    },
  );

  app.get<{
    Querystring: { coins?: string; limit?: number };
  }>(
    '/api/hyperliquid/funding',
    {
      schema: {
        tags: ['Hyperliquid'],
        summary: 'Hyperliquid perpetual funding rates, annualised APR, mark price, and open interest',
        querystring: {
          type: 'object',
          properties: {
            coins: {
              type: 'string',
              description:
                'Comma-separated coin names (e.g. BTC,ETH,SOL,HYPE). Omit for top perps by open interest.',
            },
            limit: { type: 'integer', minimum: 1, maximum: 200, default: 20 },
          },
        },
      },
    },
    async (request) => {
      const coins = parseStrictCoins(request.query.coins);
      const limit = validateIntegerRange(request.query.limit ?? 20, 1, 200, 'limit');
      const perps = await fetchHyperliquidPerps(coins);
      return {
        count: Math.min(perps.length, limit),
        perps: perps.slice(0, limit),
        fetchedAt: new Date().toISOString(),
      };
    },
  );

  app.get<{
    Params: { coin: string };
    Querystring: { depth?: number };
  }>(
    '/api/hyperliquid/book/:coin',
    {
      schema: {
        tags: ['Hyperliquid'],
        summary: 'Hyperliquid L2 perpetual order book with spread and top-of-book depth',
        params: {
          type: 'object',
          required: ['coin'],
          properties: {
            coin: { type: 'string' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            depth: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
          },
        },
      },
    },
    async (request) => {
      const coin = validateSymbol(request.params.coin, 'coin');
      const depth = validateIntegerRange(request.query.depth ?? 10, 1, 50, 'depth');
      return fetchOrderBook('hyperliquid', coin, depth);
    },
  );

  app.get<{
    Params: { coin: string };
    Querystring: { interval?: string; limit?: number };
  }>(
    '/api/hyperliquid/candles/:coin',
    {
      schema: {
        tags: ['Hyperliquid'],
        summary: 'Hyperliquid perpetual OHLCV candles',
        params: {
          type: 'object',
          required: ['coin'],
          properties: {
            coin: { type: 'string' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            interval: { type: 'string', enum: [...VALID_CANDLE_INTERVALS], default: '1h' },
            limit: { type: 'integer', minimum: 1, maximum: 500, default: 24 },
          },
        },
      },
    },
    async (request) => {
      const coin = validateSymbol(request.params.coin, 'coin');
      const interval = validateCandleInterval(request.query.interval ?? '1h');
      const limit = validateIntegerRange(request.query.limit ?? 24, 1, 500, 'limit');
      const candles = await fetchHyperliquidCandles(coin, interval, limit);
      return {
        coin,
        interval,
        count: candles.length,
        candles,
      };
    },
  );

  app.get<{
    Params: { address: string };
  }>(
    '/api/hyperliquid/account/:address',
    {
      schema: {
        tags: ['Hyperliquid'],
        summary: 'Read-only Hyperliquid clearinghouse account summary and open perpetual positions',
        params: {
          type: 'object',
          required: ['address'],
          properties: {
            address: { type: 'string', pattern: '^0x[a-fA-F0-9]{40}$' },
          },
        },
      },
    },
    async (request) => {
      const address = validateEvmAddress(request.params.address);
      return fetchHyperliquidAccount(address);
    },
  );

  app.get<{
    Params: { exchange: string; symbol: string };
    Querystring: { depth?: number };
  }>(
    '/api/analytics/imbalance/:exchange/:symbol',
    {
      schema: {
        tags: ['Analytics'],
        summary: 'Compute top-of-book USD depth imbalance, weighted mid-price, and pressure signal',
        params: {
          type: 'object',
          required: ['exchange', 'symbol'],
          properties: {
            exchange: { type: 'string', enum: [...ALL_EXCHANGES] },
            symbol: { type: 'string' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            depth: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
          },
        },
      },
    },
    async (request) => {
      const exchange = validateExchangeId(request.params.exchange);
      const symbol = validateSymbol(request.params.symbol);
      const depth = validateIntegerRange(request.query.depth ?? 10, 1, 50, 'depth');
      const book = await fetchOrderBook(exchange, symbol, depth);
      return computeOrderBookImbalance(book, depth);
    },
  );

  app.get<{
    Params: { symbol: string };
    Querystring: { exchanges?: string };
  }>(
    '/api/analytics/spread/:symbol',
    {
      schema: {
        tags: ['Analytics'],
        summary: 'Summarise cross-exchange spread, arbitrage edge (bps), median mid-price, and venue deviations',
        params: {
          type: 'object',
          required: ['symbol'],
          properties: {
            symbol: { type: 'string', description: 'Base asset symbol, e.g. BTC, ETH, SOL, HYPE' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            exchanges: {
              type: 'string',
              description: 'Optional comma-separated exchange IDs (defaults to all 10)',
            },
          },
        },
      },
    },
    async (request) => {
      const symbol = validateSymbol(request.params.symbol);
      const exchanges = parseStrictExchanges(request.query.exchanges);
      const comparison = await comparePrices(symbol, exchanges);
      return summariseCrossExchangeSpread(comparison);
    },
  );

  app.get<{
    Querystring: { coins?: string; limit?: number };
  }>(
    '/api/analytics/hyperliquid/funding-extremes',
    {
      schema: {
        tags: ['Analytics'],
        summary: 'Rank highest positive and most negative Hyperliquid perpetual funding APR markets',
        querystring: {
          type: 'object',
          properties: {
            coins: {
              type: 'string',
              description: 'Optional comma-separated coin filter (omit to rank across all Hyperliquid perps)',
            },
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
          },
        },
      },
    },
    async (request) => {
      const coins = parseStrictCoins(request.query.coins);
      const limit = validateIntegerRange(request.query.limit ?? 10, 1, 50, 'limit');
      const perps = await fetchHyperliquidPerps(coins);
      return rankHyperliquidFundingExtremes(perps, limit);
    },
  );

  app.get<{
    Querystring: { coins?: string };
  }>(
    '/ws/hyperliquid/mids',
    { websocket: true },
    (socket, request) => {
      let coins: string[];
      try {
        const parsed = parseStrictCoins(request.query.coins);
        coins = parsed.length > 0 ? parsed : ['BTC', 'ETH', 'SOL', 'HYPE'];
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (socket.readyState === 1) {
          socket.send(JSON.stringify({ channel: 'error', message }));
        }
        socket.close(1008, 'Invalid coins parameter');
        return;
      }

      const wsClient = new WebsocketClient({ connectionTimeout: 10_000 }, quietWsLogger);
      let closed = false;

      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        wsClient.closeAll();
      };

      wsClient.on('message', (event: WebsocketMessageEvent) => {
        if (closed || event.channel !== 'allMids' || socket.readyState !== 1) return;
        const updatedAt = new Date().toISOString();
        const updates: MidPriceUpdate[] = [];
        for (const coin of coins) {
          const mid = Number(event.data.mids[coin]);
          if (Number.isFinite(mid) && mid > 0) {
            updates.push({ coin, mid, updatedAt });
          }
        }
        if (updates.length > 0) {
          socket.send(JSON.stringify({ channel: 'allMids', updates }));
        }
      });

      wsClient.on('exception', (err: unknown) => {
        if (!closed && socket.readyState === 1) {
          const message = err instanceof Error ? err.message : String(err);
          socket.send(JSON.stringify({ channel: 'error', message }));
        }
      });

      socket.on('close', cleanup);
      socket.on('error', cleanup);

      void wsClient.subscribe({ type: 'allMids' }).catch((err: unknown) => {
        if (!closed && socket.readyState === 1) {
          const message = err instanceof Error ? err.message : String(err);
          socket.send(JSON.stringify({ channel: 'error', message }));
          socket.close();
        }
        cleanup();
      });
    },
  );

  await app.ready();
  return app;
}
