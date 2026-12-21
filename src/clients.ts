import { RestClient as HyperliquidClient } from '@siebly/hyperliquid-api';
import { MainClient as BinanceClient } from 'binance';
import { RestClientV5 as BybitClient } from 'bybit-api';
import { RestClient as OkxClient } from 'okx-api';
import { RestClientV2 as BitgetClient } from 'bitget-api';
import { SpotClient as KucoinSpotClient } from 'kucoin-api';
import { RestClient as GateClient } from 'gateio-api';
import { CBAdvancedTradeClient } from 'coinbase-api';
import { SpotClient as KrakenSpotClient } from '@siebly/kraken-api';
import { SpotClient as HtxSpotClient } from '@siebly/htx-api';
import type { ExchangeId } from './types.js';

export interface PublicClientMap {
  hyperliquid: HyperliquidClient;
  binance: BinanceClient;
  bybit: BybitClient;
  okx: OkxClient;
  bitget: BitgetClient;
  kucoin: KucoinSpotClient;
  gateio: GateClient;
  coinbase: CBAdvancedTradeClient;
  kraken: KrakenSpotClient;
  htx: HtxSpotClient;
}

const cache = new Map<ExchangeId, PublicClientMap[ExchangeId]>();

function createPublicClient<E extends ExchangeId>(exchange: E): PublicClientMap[E] {
  switch (exchange) {
    case 'hyperliquid':
      return new HyperliquidClient() as PublicClientMap[E];
    case 'binance':
      return new BinanceClient() as PublicClientMap[E];
    case 'bybit':
      return new BybitClient() as PublicClientMap[E];
    case 'okx':
      return new OkxClient() as PublicClientMap[E];
    case 'bitget':
      return new BitgetClient() as PublicClientMap[E];
    case 'kucoin':
      return new KucoinSpotClient() as PublicClientMap[E];
    case 'gateio':
      return new GateClient() as PublicClientMap[E];
    case 'coinbase':
      return new CBAdvancedTradeClient() as PublicClientMap[E];
    case 'kraken':
      return new KrakenSpotClient() as PublicClientMap[E];
    case 'htx':
      return new HtxSpotClient() as PublicClientMap[E];
  }
}

export function getPublicClient<E extends ExchangeId>(exchange: E): PublicClientMap[E] {
  const existing = cache.get(exchange);
  if (existing) {
    return existing as PublicClientMap[E];
  }
  const client = createPublicClient(exchange);
  cache.set(exchange, client);
  return client;
}

export function getHyperliquidClient(): HyperliquidClient {
  return getPublicClient('hyperliquid');
}

export function publicClientCacheSize(): number {
  return cache.size;
}

export function clearClientCache(): void {
  cache.clear();
}
