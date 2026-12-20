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
  EXCHANGE_INFOS,
  comparePrices,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
  isCandleInterval,
  isExchangeId,
  normalizeBase,
  parseExchangeList,
} from './exchanges.js';
import { ALL_EXCHANGES, VALID_CANDLE_INTERVALS, type MidPriceUpdate } from './types.js';

export interface BuildServerOptions {
  logger?: boolean;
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

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Fastify Crypto Market API',
        description:
          'Typed Fastify v5 REST, OpenAPI 3.1, and WebSocket market data API for Hyperliquid perpetuals and 10 crypto exchanges.',
        version: '0.1.0',
      },
      tags: [
        { name: 'System', description: 'Health and supported exchange catalogue' },
        { name: 'Cross-Exchange', description: 'Multi-exchange price comparison and L2 order books' },
        { name: 'Hyperliquid', description: 'Hyperliquid perpetuals funding, order books, candles, accounts, and live streams' },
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
        summary: 'Service health check',
        response: {
          200: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              exchanges: { type: 'integer' },
              timestamp: { type: 'string' },
            },
          },
        },
      },
    },
    async () => ({
      status: 'ok',
      exchanges: ALL_EXCHANGES.length,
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
        summary: 'List all 10 supported exchanges and their SDK packages',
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
            symbol: { type: 'string', description: 'Base asset symbol, e.g. BTC, ETH, SOL' },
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
      const exchanges = parseExchangeList(request.query.exchanges);
      return comparePrices(request.params.symbol, exchanges);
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
    async (request, reply) => {
      const exchange = request.params.exchange.toLowerCase();
      if (!isExchangeId(exchange)) {
        return reply.code(400).send({ error: `Unsupported exchange: ${exchange}` });
      }
      return fetchOrderBook(exchange, request.params.symbol, request.query.depth ?? 10);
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
              description: 'Comma-separated coin names (e.g. BTC,ETH,SOL,HYPE). Omit for top perps by open interest.',
            },
            limit: { type: 'integer', minimum: 1, maximum: 200, default: 20 },
          },
        },
      },
    },
    async (request) => {
      const coins = request.query.coins
        ? request.query.coins.split(',').map((c) => c.trim()).filter(Boolean)
        : [];
      const perps = await fetchHyperliquidPerps(coins);
      const limit = request.query.limit ?? 20;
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
    async (request) => fetchOrderBook('hyperliquid', request.params.coin, request.query.depth ?? 10),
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
    async (request, reply) => {
      const interval = request.query.interval ?? '1h';
      if (!isCandleInterval(interval)) {
        return reply.code(400).send({ error: `Unsupported interval: ${interval}` });
      }
      const candles = await fetchHyperliquidCandles(
        request.params.coin,
        interval,
        request.query.limit ?? 24,
      );
      return {
        coin: normalizeBase(request.params.coin),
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
    async (request) => fetchHyperliquidAccount(request.params.address),
  );

  app.get<{
    Querystring: { coins?: string };
  }>(
    '/ws/hyperliquid/mids',
    { websocket: true },
    (socket, request) => {
      const coins = request.query.coins
        ? request.query.coins
            .split(',')
            .map((c) => normalizeBase(c))
            .filter(Boolean)
        : ['BTC', 'ETH', 'SOL', 'HYPE'];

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
