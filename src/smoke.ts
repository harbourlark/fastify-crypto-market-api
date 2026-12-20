import WebSocket from 'ws';
import { buildServer } from './server.js';
import type {
  ComparePricesResult,
  ExchangeInfo,
  HyperliquidAccount,
  HyperliquidPerp,
  MidPriceUpdate,
  NormalizedOrderBook,
} from './types.js';

const HLP_VAULT_ADDRESS = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Smoke check failed: ${message}`);
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  assert(res.ok, `GET ${url} returned HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function run(): Promise<void> {
  const app = await buildServer({ logger: false });
  const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

  try {
    // 1. Health
    const health = await getJson<{ status: string; exchanges: number }>(`${baseUrl}/health`);
    assert(health.status === 'ok' && health.exchanges === 10, 'Health check unexpected');
    console.log(`[1/9] GET /health -> ok (${health.exchanges} exchanges)`);

    // 2. OpenAPI 3.1 spec
    const spec = await getJson<{ openapi: string; paths: Record<string, unknown> }>(`${baseUrl}/openapi.json`);
    const pathCount = Object.keys(spec.paths ?? {}).length;
    assert(spec.openapi.startsWith('3.') && pathCount >= 7, `OpenAPI spec incomplete (${pathCount} paths)`);
    console.log(`[2/9] GET /openapi.json -> OpenAPI ${spec.openapi} (${pathCount} routes)`);

    // 3. Exchanges catalogue
    const exList = await getJson<{ count: number; exchanges: ExchangeInfo[] }>(`${baseUrl}/api/exchanges`);
    assert(exList.count === 10 && exList.exchanges.length === 10, 'Expected 10 exchanges');
    console.log(`[3/9] GET /api/exchanges -> ${exList.count} active exchanges`);

    // 4. Cross-exchange BTC prices across all 10 active SDKs
    const prices = await getJson<ComparePricesResult>(`${baseUrl}/api/prices/BTC`);
    assert(prices.tickers.length === 10 && prices.errors.length === 0, `Expected 10/10 exchanges, got ${prices.tickers.length} ok, ${prices.errors.length} err: ${JSON.stringify(prices.errors)}`);
    const low = prices.tickers[0];
    const high = prices.tickers[prices.tickers.length - 1];
    console.log(
      `[4/9] GET /api/prices/BTC -> 10/10 exchanges ok (low: ${low.exchange} $${low.midPrice}, high: ${high.exchange} $${high.midPrice}, spread: ${prices.crossExchangeSpreadBps} bps)`,
    );

    // 5. Hyperliquid funding & open interest
    const funding = await getJson<{ count: number; perps: HyperliquidPerp[] }>(
      `${baseUrl}/api/hyperliquid/funding?coins=BTC,ETH,SOL,HYPE`,
    );
    assert(funding.perps.length === 4, `Expected 4 perps, got ${funding.perps.length}`);
    console.log(
      `[5/9] GET /api/hyperliquid/funding -> ${funding.perps.map((p) => `${p.coin} ${p.fundingAprPercent}% APR`).join(', ')}`,
    );

    // 6. Hyperliquid L2 order book
    const book = await getJson<NormalizedOrderBook>(`${baseUrl}/api/hyperliquid/book/ETH?depth=5`);
    assert(book.bids.length === 5 && book.asks.length === 5, 'Expected 5 bid/ask levels');
    console.log(
      `[6/9] GET /api/hyperliquid/book/ETH -> bid ${book.bids[0].price} / ask ${book.asks[0].price} (${book.spreadBps} bps)`,
    );

    // 7. Hyperliquid candles
    const candles = await getJson<{ count: number; candles: Array<{ close: number }> }>(
      `${baseUrl}/api/hyperliquid/candles/BTC?interval=1h&limit=12`,
    );
    assert(candles.count === 12, `Expected 12 candles, got ${candles.count}`);
    console.log(`[7/9] GET /api/hyperliquid/candles/BTC -> ${candles.count} 1h candles (last close ${candles.candles[candles.candles.length - 1].close})`);

    // 8. Hyperliquid read-only account summary (HLP vault)
    const account = await getJson<HyperliquidAccount>(`${baseUrl}/api/hyperliquid/account/${HLP_VAULT_ADDRESS}`);
    assert(account.accountValue > 0, 'Expected positive HLP vault account value');
    console.log(
      `[8/9] GET /api/hyperliquid/account/HLP -> accountValue $${account.accountValue.toLocaleString('en-US', { maximumFractionDigits: 2 })}, ${account.positions.length} positions`,
    );

    // 9. Live WebSocket stream (/ws/hyperliquid/mids)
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
      `[9/9] WS /ws/hyperliquid/mids -> live tick: ${firstBatch.map((u) => `${u.coin}=${u.mid}`).join(', ')}`,
    );
    console.log('\nAll 9/9 live mainnet Fastify smoke checks passed.');
  } finally {
    await app.close();
  }
}

run().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
