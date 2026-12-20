import type { CandleInterval } from '@siebly/hyperliquid-api';

export const ALL_EXCHANGES = [
  'hyperliquid',
  'binance',
  'bybit',
  'okx',
  'bitget',
  'kucoin',
  'gateio',
  'coinbase',
  'kraken',
  'htx',
] as const;

export type ExchangeId = (typeof ALL_EXCHANGES)[number];

export const VALID_CANDLE_INTERVALS: readonly CandleInterval[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '8h',
  '12h',
  '1d',
  '3d',
  '1w',
  '1M',
] as const;

export interface ExchangeInfo {
  id: ExchangeId;
  name: string;
  sdk: string;
  marketFormat: string;
}

export interface BookLevel {
  price: number;
  size: number;
}

export interface NormalizedOrderBook {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  bids: BookLevel[];
  asks: BookLevel[];
  spreadBps: number | null;
  topBidDepthUsd: number;
  topAskDepthUsd: number;
  latencyMs: number;
  timestampMs: number;
}

export interface ExchangeTicker {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  latencyMs: number;
}

export interface ExchangeError {
  exchange: ExchangeId;
  message: string;
}

export interface ComparePricesResult {
  symbol: string;
  tickers: ExchangeTicker[];
  errors: ExchangeError[];
  bestBidExchange: ExchangeId | null;
  bestBidPrice: number | null;
  bestAskExchange: ExchangeId | null;
  bestAskPrice: number | null;
  crossExchangeSpreadBps: number | null;
  fetchedAt: string;
}

export interface HyperliquidPerp {
  coin: string;
  markPrice: number;
  oraclePrice: number;
  fundingRateHourly: number;
  fundingAprPercent: number;
  openInterestUsd: number;
  dayVolumeUsd: number;
}

export interface Candle {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  trades: number;
}

export interface HyperliquidPosition {
  coin: string;
  size: number;
  entryPrice: number | null;
  positionValue: number;
  unrealizedPnl: number;
}

export interface HyperliquidAccount {
  address: string;
  accountValue: number;
  totalNotional: number;
  withdrawable: number;
  positions: HyperliquidPosition[];
}

export interface MidPriceUpdate {
  coin: string;
  mid: number;
  updatedAt: string;
}
