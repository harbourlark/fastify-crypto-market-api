import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { clearClientCache, publicClientCacheSize } from './clients.js';
import type {
  CrossExchangeSpreadSummary,
  FundingExtremes,
  OrderBookImbalance,
} from './analytics.js';
import { buildServer } from './server.js';
import type {
  ComparePricesResult,
  HyperliquidAccount,
  HyperliquidPerp,
  MidPriceUpdate,
  NormalizedOrderBook,
} from './types.js';

const HLP_VAULT_ADDRESS = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Smoke assertion failed: ${message}`);
  }
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`GET ${url} returned ${res.status}: ${await res.text()}`);
  }
  return (await res.json()) as T;
}

async function expectStatus(url: string, expectedStatus: number, init?: RequestInit): Promise<void> {
  const res = await fetch(url, init);
  assert(
    res.status === expectedStatus,
    `${init?.method ?? 'GET'} ${url} expected HTTP ${expectedStatus}, got ${res.status}`,
  );
}

async function run(): Promise<void> {
  clearClientCache();
  assert(publicClientCacheSize() === 0, 'Expected empty Siebly SDK client cache at start');

  const app = await buildServer({ logger: false, cors: true });
  try {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const baseUrl = address;
    console.log(`Fastify server listening on ${baseUrl}`);

    // 1. Cold health check
    const healthCold = await getJson<{ status: string; exchanges: number; cachedClients: number }>(
      `${baseUrl}/health`,
    );
    assert(
      healthCold.status === 'ok' && healthCold.exchanges === 10 && healthCold.cachedClients === 0,
      `Unexpected cold health payload: ${JSON.stringify(healthCold)}`,
    );
    console.log(`[1/16] GET /health (cold) -> ok, 10 exchanges, cachedClients=0`);

    // 2. OpenAPI 3.1 spec
    const spec = await getJson<{ openapi: string; info: { version: string }; paths: Record<string, unknown> }>(
      `${baseUrl}/openapi.json`,
    );
    assert(spec.openapi.startsWith('3.1'), `Expected OpenAPI 3.1, got ${spec.openapi}`);
    assert(spec.info.version === '0.2.0', `Expected version 0.2.0, got ${spec.info.version}`);
    assert(Object.keys(spec.paths).length >= 10, 'Expected at least 10 OpenAPI paths');
    console.log(`[2/16] GET /openapi.json -> OpenAPI ${spec.openapi} v${spec.info.version} (${Object.keys(spec.paths).length} paths)`);

    // 3. Supported exchanges catalogue
    const catalogue = await getJson<{ count: number }>(`${baseUrl}/api/exchanges`);
    assert(catalogue.count === 10, `Expected 10 exchanges, got ${catalogue.count}`);
    console.log(`[3/16] GET /api/exchanges -> ${catalogue.count} active Siebly SDK exchanges`);

    // 4. Cross-exchange live BTC price comparison (all 10 exchanges)
    const btc = await getJson<ComparePricesResult>(`${baseUrl}/api/prices/BTC`);
    assert(btc.tickers.length === 10, `Expected 10/10 live BTC tickers, got ${btc.tickers.length} (errors: ${JSON.stringify(btc.errors)})`);
    console.log(
      `[4/16] GET /api/prices/BTC -> ${btc.tickers.length}/10 live exchanges, bestBid ${btc.bestBidExchange}=${btc.bestBidPrice}, bestAsk ${btc.bestAskExchange}=${btc.bestAskPrice}, crossSpread ${btc.crossExchangeSpreadBps} bps`,
    );

    // 5. Warm Siebly SDK client cache verification + subset deduplication
    const healthWarm = await getJson<{ cachedClients: number }>(`${baseUrl}/health`);
    assert(healthWarm.cachedClients === 10, `Expected 10 cached Siebly clients, got ${healthWarm.cachedClients}`);
    const ethSubset = await getJson<ComparePricesResult>(
      `${baseUrl}/api/prices/ETH?exchanges=hyperliquid,binance,hyperliquid`,
    );
    assert(ethSubset.tickers.length === 2, `Expected 2 deduplicated tickers, got ${ethSubset.tickers.length}`);
    console.log(
      `[5/16] Client cache warm (10/10) + GET /api/prices/ETH subset deduplication -> 2/2 exchanges`,
    );

    // 6. Hyperliquid L2 order book
    const hlBook = await getJson<NormalizedOrderBook>(`${baseUrl}/api/hyperliquid/book/BTC?depth=5`);
    assert(hlBook.bids.length === 5 && hlBook.asks.length === 5, 'Expected 5 bid/ask levels');
    console.log(
      `[6/16] GET /api/hyperliquid/book/BTC?depth=5 -> topBid ${hlBook.bids[0].price}, topAsk ${hlBook.asks[0].price}, spread ${hlBook.spreadBps} bps`,
    );

    // 7. Cross-exchange L2 order book (Binance)
    const binanceBook = await getJson<NormalizedOrderBook>(`${baseUrl}/api/orderbook/binance/ETH?depth=5`);
    assert(binanceBook.bids.length === 5 && binanceBook.asks.length === 5, 'Expected 5 Binance ETH levels');
    console.log(
      `[7/16] GET /api/orderbook/binance/ETH?depth=5 -> topBid ${binanceBook.bids[0].price}, topAsk ${binanceBook.asks[0].price}`,
    );

    // 8. Hyperliquid perpetual funding rates & open interest
    const funding = await getJson<{ count: number; perps: HyperliquidPerp[] }>(
      `${baseUrl}/api/hyperliquid/funding?coins=BTC,ETH,SOL,HYPE`,
    );
    assert(funding.count === 4, `Expected 4 funding rows, got ${funding.count}`);
    console.log(
      `[8/16] GET /api/hyperliquid/funding -> ${funding.perps.map((p) => `${p.coin}=${p.fundingAprPercent}%`).join(', ')}`,
    );

    // 9. Hyperliquid OHLCV candles
    const candles = await getJson<{ count: number; candles: Array<{ close: number }> }>(
      `${baseUrl}/api/hyperliquid/candles/BTC?interval=1h&limit=12`,
    );
    assert(candles.count === 12, `Expected 12 candles, got ${candles.count}`);
    console.log(
      `[9/16] GET /api/hyperliquid/candles/BTC -> ${candles.count} 1h candles (last close ${candles.candles[candles.candles.length - 1].close})`,
    );

    // 10. Hyperliquid read-only account summary (HLP vault)
    const account = await getJson<HyperliquidAccount>(`${baseUrl}/api/hyperliquid/account/${HLP_VAULT_ADDRESS}`);
    assert(account.accountValue > 0, 'Expected positive HLP vault account value');
    console.log(
      `[10/16] GET /api/hyperliquid/account/HLP -> accountValue $${account.accountValue.toLocaleString('en-US', { maximumFractionDigits: 2 })}, ${account.positions.length} positions`,
    );

    // 11. Strict HTTP 400 validation & CORS preflight
    await expectStatus(`${baseUrl}/api/prices/BTC?exchanges=notanexchange`, 400);
    await expectStatus(`${baseUrl}/api/prices/BTC!!`, 400);
    await expectStatus(`${baseUrl}/api/orderbook/unknown/BTC`, 400);
    await expectStatus(`${baseUrl}/api/orderbook/hyperliquid/BTC?depth=999`, 400);
    await expectStatus(`${baseUrl}/api/hyperliquid/funding?coins=BTC,BAD!!`, 400);
    await expectStatus(`${baseUrl}/api/hyperliquid/candles/BTC?interval=99m`, 400);
    await expectStatus(`${baseUrl}/api/hyperliquid/account/0x1234`, 400);
    const preflight = await fetch(`${baseUrl}/health`, { method: 'OPTIONS' });
    assert(
      preflight.status === 204 && preflight.headers.get('access-control-allow-origin') === '*',
      `Unexpected CORS preflight response: ${preflight.status}`,
    );
    console.log('[11/16] Validation (7/7 HTTP 400 checks) + CORS OPTIONS 204 preflight -> PASS');

    // 12. CLI flags (--help, --version, invalid flag exit code 2)
    const cliPath = fileURLToPath(new URL('./cli.js', import.meta.url));
    const versionOut = execFileSync(process.execPath, [cliPath, '--version'], { encoding: 'utf8' }).trim();
    assert(versionOut === '0.2.0', `Expected CLI --version 0.2.0, got ${versionOut}`);
    const helpOut = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
    assert(helpOut.includes('--port') && helpOut.includes('--cors'), 'Expected CLI --help output');
    let invalidExitCode = 0;
    try {
      execFileSync(process.execPath, [cliPath, '--bogus-flag'], { stdio: 'pipe' });
    } catch (err: unknown) {
      invalidExitCode = (err as { status?: number }).status ?? 1;
    }
    assert(invalidExitCode === 2, `Expected exit code 2 for invalid CLI flag, got ${invalidExitCode}`);
    console.log('[12/16] CLI --version, --help, and exit code 2 on invalid flag -> PASS');

    // 13. Live WebSocket stream (/ws/hyperliquid/mids)
    const wsUrl = `${baseUrl.replace(/^http/, 'ws')}/ws/hyperliquid/mids?coins=BTC,ETH,SOL,HYPE`;
    const firstBatch = await new Promise<MidPriceUpdate[]>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Timed out waiting for live Hyperliquid WS tick'));
      }, 15_000);

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { channel: string; updates?: MidPriceUpdate[]; message?: string };
        if (msg.channel === 'allMids' && msg.updates && msg.updates.length > 0) {
          clearTimeout(timer);
          ws.close();
          resolve(msg.updates);
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert(firstBatch.length >= 3, 'Expected at least 3 coin mids from WS');
    console.log(
      `[13/16] WS /ws/hyperliquid/mids -> live tick: ${firstBatch.map((u) => `${u.coin}=${u.mid}`).join(', ')}`,
    );
    // 14. Analytics: Hyperliquid order book imbalance
    const imbalance = await getJson<OrderBookImbalance>(
      `${baseUrl}/api/analytics/imbalance/hyperliquid/BTC?depth=10`,
    );
    assert(imbalance.levelsEvaluated === 10 && imbalance.totalDepthUsd > 0, 'Expected 10 evaluated imbalance levels');
    console.log(
      `[14/16] GET /api/analytics/imbalance/hyperliquid/BTC -> ratio ${imbalance.imbalanceRatio} (${imbalance.pressure}), depth ${imbalance.totalDepthUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
    );

    // 15. Analytics: Cross-exchange spread summary (all 10 exchanges)
    const spreadSummary = await getJson<CrossExchangeSpreadSummary>(`${baseUrl}/api/analytics/spread/BTC`);
    assert(spreadSummary.venueCount === 10 && spreadSummary.medianMidPrice !== null, 'Expected 10 venues in spread summary');
    console.log(
      `[15/16] GET /api/analytics/spread/BTC -> ${spreadSummary.venueCount}/10 venues, median ${spreadSummary.medianMidPrice}, arb edge ${spreadSummary.arbitrageEdgeBps} bps`,
    );

    // 16. Analytics: Hyperliquid funding extremes
    const extremes = await getJson<FundingExtremes>(
      `${baseUrl}/api/analytics/hyperliquid/funding-extremes?limit=5`,
    );
    assert(extremes.evaluatedCount >= 50 && extremes.highestPositive.length === 5, 'Expected >= 50 evaluated perps');
    console.log(
      `[16/16] GET /api/analytics/hyperliquid/funding-extremes -> ${extremes.evaluatedCount} perps, top positive ${extremes.highestPositive[0].coin}=${extremes.highestPositive[0].fundingAprPercent}%, most negative ${extremes.mostNegative[0].coin}=${extremes.mostNegative[0].fundingAprPercent}%`,
    );

    console.log('\nAll 16/16 live mainnet Fastify smoke checks passed.');
  } finally {
    await app.close();
  }
}

run().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
