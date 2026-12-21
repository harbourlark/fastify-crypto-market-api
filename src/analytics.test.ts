import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCrossExchangeSpread,
} from './analytics.js';
import { buildServer } from './server.js';
import type { ComparePricesResult, HyperliquidPerp, NormalizedOrderBook } from './types.js';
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

describe('analytics: computeOrderBookImbalance', () => {
  const sampleBook: NormalizedOrderBook = {
    exchange: 'hyperliquid',
    market: 'BTC',
    symbol: 'BTC',
    bids: [
      { price: 100_000, size: 3 },
      { price: 99_990, size: 2 },
      { price: 99_980, size: 1 },
    ],
    asks: [
      { price: 100_010, size: 1 },
      { price: 100_020, size: 1 },
      { price: 100_030, size: 1 },
    ],
    spreadBps: 1,
    topBidDepthUsd: 300_000,
    topAskDepthUsd: 100_010,
    latencyMs: 12,
    timestampMs: 1_700_000_000_000,
  };

  it('computes bid-heavy imbalance, weighted mid, and respects level cap', () => {
    const full = computeOrderBookImbalance(sampleBook, 10);
    assert.equal(full.exchange, 'hyperliquid');
    assert.equal(full.levelsEvaluated, 3);
    assert.equal(full.pressure, 'bid-heavy');
    assert.ok(full.imbalanceRatio > 0.3 && full.imbalanceRatio < 0.4);
    assert.ok(full.weightedMidPrice !== null && full.weightedMidPrice > 100_005);

    const top1 = computeOrderBookImbalance(sampleBook, 1);
    assert.equal(top1.levelsEvaluated, 1);
    assert.equal(top1.bidDepthUsd, 300_000);
    assert.equal(top1.askDepthUsd, 100_010);
  });

  it('handles ask-heavy and empty books cleanly', () => {
    const askHeavy = computeOrderBookImbalance({
      ...sampleBook,
      bids: [{ price: 100, size: 1 }],
      asks: [{ price: 101, size: 5 }],
    });
    assert.equal(askHeavy.pressure, 'ask-heavy');
    assert.ok(askHeavy.imbalanceRatio < -0.5);

    const empty = computeOrderBookImbalance({
      ...sampleBook,
      bids: [],
      asks: [],
      spreadBps: null,
    });
    assert.equal(empty.totalDepthUsd, 0);
    assert.equal(empty.imbalanceRatio, 0);
    assert.equal(empty.weightedMidPrice, null);
    assert.equal(empty.pressure, 'balanced');
  });
});

describe('analytics: summariseCrossExchangeSpread', () => {
  it('identifies cheapest ask, richest bid, arbitrage edge, and median deviations', () => {
    const comparison: ComparePricesResult = {
      symbol: 'BTC',
      tickers: [
        { exchange: 'hyperliquid', market: 'BTC', symbol: 'BTC', bestBid: 100_050, bestAsk: 100_060, midPrice: 100_055, spreadBps: 1, latencyMs: 10 },
        { exchange: 'binance', market: 'BTCUSDT', symbol: 'BTC', bestBid: 99_990, bestAsk: 100_000, midPrice: 99_995, spreadBps: 1, latencyMs: 14 },
        { exchange: 'coinbase', market: 'BTC-USD', symbol: 'BTC', bestBid: 100_010, bestAsk: 100_020, midPrice: 100_015, spreadBps: 1, latencyMs: 18 },
      ],
      errors: [],
      bestBidExchange: 'hyperliquid',
      bestBidPrice: 100_050,
      bestAskExchange: 'binance',
      bestAskPrice: 100_000,
      crossExchangeSpreadBps: 5,
      fetchedAt: '2026-12-21T20:00:00.000Z',
    };

    const summary = summariseCrossExchangeSpread(comparison);
    assert.equal(summary.venueCount, 3);
    assert.equal(summary.medianMidPrice, 100_015);
    assert.equal(summary.cheapestAskExchange, 'binance');
    assert.equal(summary.richestBidExchange, 'hyperliquid');
    assert.equal(summary.arbitrageEdgeBps, 5);
    assert.equal(summary.deviations.length, 3);
    assert.equal(summary.deviations[0].exchange, 'hyperliquid');
    assert.ok(summary.deviations[0].deviationBps > 0);
  });

  it('returns null metrics when no valid tickers exist', () => {
    const empty = summariseCrossExchangeSpread({
      symbol: 'ETH',
      tickers: [],
      errors: [{ exchange: 'binance', message: 'timeout' }],
      bestBidExchange: null,
      bestBidPrice: null,
      bestAskExchange: null,
      bestAskPrice: null,
      crossExchangeSpreadBps: null,
      fetchedAt: '2026-12-21T20:00:00.000Z',
    });
    assert.equal(empty.venueCount, 0);
    assert.equal(empty.medianMidPrice, null);
    assert.equal(empty.arbitrageEdgeBps, null);
  });
});

describe('analytics: rankHyperliquidFundingExtremes', () => {
  const perps: HyperliquidPerp[] = [
    { coin: 'BTC', markPrice: 100_000, oraclePrice: 99_990, fundingRateHourly: 0.0000125, fundingAprPercent: 10.95, openInterestUsd: 500_000_000, dayVolumeUsd: 1_000_000_000 },
    { coin: 'ETH', markPrice: 3_500, oraclePrice: 3_501, fundingRateHourly: -0.00002, fundingAprPercent: -17.52, openInterestUsd: 300_000_000, dayVolumeUsd: 700_000_000 },
    { coin: 'HYPE', markPrice: 25, oraclePrice: 24.9, fundingRateHourly: 0.00005, fundingAprPercent: 43.8, openInterestUsd: 200_000_000, dayVolumeUsd: 400_000_000 },
    { coin: 'SOL', markPrice: 200, oraclePrice: 200.1, fundingRateHourly: -0.000005, fundingAprPercent: -4.38, openInterestUsd: 100_000_000, dayVolumeUsd: 300_000_000 },
  ];

  it('ranks positive and negative funding extremes and computes summary stats', () => {
    const extremes = rankHyperliquidFundingExtremes(perps, 2);
    assert.equal(extremes.evaluatedCount, 4);
    assert.equal(extremes.totalOpenInterestUsd, 1_100_000_000);
    assert.equal(extremes.highestPositive.map((p) => p.coin).join(','), 'HYPE,BTC');
    assert.equal(extremes.mostNegative.map((p) => p.coin).join(','), 'ETH,SOL');
    assert.ok(extremes.meanAprPercent !== null);
    assert.ok(extremes.medianAprPercent !== null);
  });

  it('handles empty perp list', () => {
    const empty = rankHyperliquidFundingExtremes([], 5);
    assert.equal(empty.evaluatedCount, 0);
    assert.equal(empty.meanAprPercent, null);
    assert.equal(empty.highestPositive.length, 0);
  });
});

describe('validation helpers', () => {
  it('normalises valid inputs and rejects malformed values with ValidationError', () => {
    assert.equal(validateSymbol('btc-usdt'), 'BTC');
    assert.equal(validateExchangeId('Hyperliquid'), 'hyperliquid');
    assert.deepEqual(parseStrictExchanges('binance,hyperliquid,binance'), ['binance', 'hyperliquid']);
    assert.deepEqual(parseStrictCoins('btc,eth,BTC'), ['BTC', 'ETH']);
    assert.equal(validateCandleInterval('1h'), '1h');
    assert.equal(
      validateEvmAddress(' 0xdfc24b077bc1425ad1dea75bcb6f8158e10df303 '),
      '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303',
    );
    assert.equal(validateIntegerRange(10, 1, 50, 'depth'), 10);

    assert.throws(() => validateSymbol('BAD!!'), ValidationError);
    assert.throws(() => validateExchangeId('unknown'), ValidationError);
    assert.throws(() => validateCandleInterval('99m'), ValidationError);
    assert.throws(() => validateEvmAddress('0x1234'), ValidationError);
    assert.throws(() => validateIntegerRange(999, 1, 50, 'depth'), ValidationError);
  });
});

describe('Fastify v5 server (zero-network app.inject)', () => {
  let app: FastifyInstance;

  before(async () => {
    app = await buildServer({ logger: false, cors: true });
  });

  after(async () => {
    await app.close();
  });

  it('serves /health, /api/exchanges (all 10 Siebly SDKs), and /openapi.json v0.2.0', async () => {
    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(healthRes.statusCode, 200);
    const health = healthRes.json<{ status: string; exchanges: number }>();
    assert.equal(health.status, 'ok');
    assert.equal(health.exchanges, 10);

    const exRes = await app.inject({ method: 'GET', url: '/api/exchanges' });
    assert.equal(exRes.statusCode, 200);
    const exBody = exRes.json<{ count: number; exchanges: Array<{ id: string; sdk: string }> }>();
    assert.equal(exBody.count, 10);
    const sdks = new Set(exBody.exchanges.map((e) => e.sdk));
    for (const expected of [
      '@siebly/hyperliquid-api',
      'binance',
      'bybit-api',
      'okx-api',
      'bitget-api',
      'kucoin-api',
      'gateio-api',
      'coinbase-api',
      '@siebly/kraken-api',
      '@siebly/htx-api',
    ]) {
      assert.ok(sdks.has(expected), `Expected SDK ${expected} in /api/exchanges`);
    }

    const specRes = await app.inject({ method: 'GET', url: '/openapi.json' });
    assert.equal(specRes.statusCode, 200);
    const spec = specRes.json<{ openapi: string; info: { version: string }; paths: Record<string, unknown> }>();
    assert.ok(spec.openapi.startsWith('3.1'));
    assert.equal(spec.info.version, '0.2.0');
    assert.ok(Object.keys(spec.paths).length >= 10);
    assert.ok('/api/analytics/imbalance/{exchange}/{symbol}' in spec.paths);
    assert.ok('/api/analytics/spread/{symbol}' in spec.paths);
    assert.ok('/api/analytics/hyperliquid/funding-extremes' in spec.paths);
  });

  it('handles CORS OPTIONS preflight and rejects invalid parameters with HTTP 400', async () => {
    const preflight = await app.inject({ method: 'OPTIONS', url: '/health' });
    assert.equal(preflight.statusCode, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], '*');

    const badUrls = [
      '/api/prices/BTC!!',
      '/api/prices/BTC?exchanges=bogus',
      '/api/orderbook/unknown/BTC',
      '/api/orderbook/hyperliquid/BTC?depth=999',
      '/api/hyperliquid/candles/BTC?interval=99m',
      '/api/hyperliquid/account/0x1234',
      '/api/analytics/imbalance/unknown/BTC',
      '/api/analytics/imbalance/hyperliquid/BTC?depth=999',
      '/api/analytics/spread/BTC?exchanges=bogus',
      '/api/analytics/hyperliquid/funding-extremes?coins=BAD!!',
      '/api/analytics/hyperliquid/funding-extremes?limit=999',
    ];

    for (const url of badUrls) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 400, `Expected HTTP 400 for ${url}, got ${res.statusCode}`);
    }
  });
});
