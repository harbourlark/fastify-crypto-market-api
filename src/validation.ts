import type { CandleInterval } from '@siebly/hyperliquid-api';
import { ALL_EXCHANGES, VALID_CANDLE_INTERVALS, type ExchangeId } from './types.js';

export class ValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

const EXCHANGE_SET = new Set<string>(ALL_EXCHANGES);
const SYMBOL_RE = /^[A-Z0-9]{1,16}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export function normalizeBase(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/[-/_]?(USDT|USDC|USD|PERP)$/, '');
}

export function validateSymbol(raw: string, field = 'symbol'): string {
  const base = normalizeBase(raw);
  if (!base || !SYMBOL_RE.test(base)) {
    throw new ValidationError(
      `Invalid ${field} "${raw}". Expected 1-16 alphanumeric characters (e.g. BTC, ETH, SOL, HYPE).`,
    );
  }
  return base;
}

export function isExchangeId(value: string): value is ExchangeId {
  return EXCHANGE_SET.has(value);
}

export function validateExchangeId(raw: string): ExchangeId {
  const id = raw.trim().toLowerCase();
  if (!isExchangeId(id)) {
    throw new ValidationError(
      `Unsupported exchange "${raw}". Supported exchanges: ${ALL_EXCHANGES.join(', ')}.`,
    );
  }
  return id;
}

export function dedupeExchanges(exchanges: readonly ExchangeId[]): ExchangeId[] {
  const seen = new Set<ExchangeId>();
  const out: ExchangeId[] = [];
  for (const ex of exchanges) {
    if (!seen.has(ex)) {
      seen.add(ex);
      out.push(ex);
    }
  }
  return out;
}

export function parseStrictExchanges(csv?: string): ExchangeId[] {
  if (csv === undefined || csv.trim() === '') {
    return [...ALL_EXCHANGES];
  }
  const parts = csv
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    throw new ValidationError('Query parameter "exchanges" must contain at least one exchange ID.');
  }
  return dedupeExchanges(parts.map((part) => validateExchangeId(part)));
}

export function parseStrictCoins(csv?: string, maxCoins = 50): string[] {
  if (csv === undefined || csv.trim() === '') {
    return [];
  }
  const parts = csv
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    throw new ValidationError('Query parameter "coins" must contain at least one coin symbol.');
  }
  if (parts.length > maxCoins) {
    throw new ValidationError(`Query parameter "coins" supports at most ${maxCoins} symbols.`);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const coin = validateSymbol(part, 'coin');
    if (!seen.has(coin)) {
      seen.add(coin);
      out.push(coin);
    }
  }
  return out;
}

export function validateIntegerRange(
  value: number,
  min: number,
  max: number,
  field: string,
): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`Parameter "${field}" must be an integer between ${min} and ${max}.`);
  }
  return value;
}

export function isCandleInterval(value: string): value is CandleInterval {
  return (VALID_CANDLE_INTERVALS as readonly string[]).includes(value);
}

export function validateCandleInterval(raw: string): CandleInterval {
  const interval = raw.trim();
  if (!isCandleInterval(interval)) {
    throw new ValidationError(
      `Unsupported interval "${raw}". Supported intervals: ${VALID_CANDLE_INTERVALS.join(', ')}.`,
    );
  }
  return interval;
}

export function validateEvmAddress(raw: string): string {
  const cleaned = raw.trim();
  if (!EVM_ADDRESS_RE.test(cleaned)) {
    throw new ValidationError('Address must be a 42-character 0x EVM address.');
  }
  return cleaned;
}
