import type {
  ComparePricesResult,
  ExchangeId,
  HyperliquidPerp,
  NormalizedOrderBook,
} from './types.js';

export interface OrderBookImbalance {
  exchange: ExchangeId;
  symbol: string;
  market: string;
  levelsEvaluated: number;
  bidDepthUsd: number;
  askDepthUsd: number;
  totalDepthUsd: number;
  imbalanceRatio: number;
  weightedMidPrice: number | null;
  spreadBps: number | null;
  pressure: 'bid-heavy' | 'ask-heavy' | 'balanced';
}

export interface ExchangeDeviation {
  exchange: ExchangeId;
  midPrice: number;
  deviationBps: number;
  spreadBps: number;
}

export interface CrossExchangeSpreadSummary {
  symbol: string;
  venueCount: number;
  medianMidPrice: number | null;
  cheapestAskExchange: ExchangeId | null;
  cheapestAskPrice: number | null;
  richestBidExchange: ExchangeId | null;
  richestBidPrice: number | null;
  arbitrageEdgeBps: number | null;
  crossExchangeSpreadBps: number | null;
  deviations: ExchangeDeviation[];
  fetchedAt: string;
}

export interface FundingExtremes {
  evaluatedCount: number;
  meanAprPercent: number | null;
  medianAprPercent: number | null;
  totalOpenInterestUsd: number;
  highestPositive: HyperliquidPerp[];
  mostNegative: HyperliquidPerp[];
}

function round(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeOrderBookImbalance(
  book: NormalizedOrderBook,
  levels = 10,
): OrderBookImbalance {
  const maxLevels = Math.max(1, Math.floor(levels));
  const topBids = book.bids.slice(0, maxLevels);
  const topAsks = book.asks.slice(0, maxLevels);

  const bidDepthUsd = topBids.reduce((sum, lvl) => sum + lvl.price * lvl.size, 0);
  const askDepthUsd = topAsks.reduce((sum, lvl) => sum + lvl.price * lvl.size, 0);
  const totalDepthUsd = bidDepthUsd + askDepthUsd;
  const imbalanceRatio = totalDepthUsd > 0 ? (bidDepthUsd - askDepthUsd) / totalDepthUsd : 0;

  let weightedMidPrice: number | null = null;
  if (topBids.length > 0 && topAsks.length > 0) {
    const bestBid = topBids[0];
    const bestAsk = topAsks[0];
    const topSize = bestBid.size + bestAsk.size;
    if (topSize > 0) {
      weightedMidPrice = round(
        (bestBid.price * bestAsk.size + bestAsk.price * bestBid.size) / topSize,
        6,
      );
    }
  }

  let pressure: OrderBookImbalance['pressure'] = 'balanced';
  if (imbalanceRatio >= 0.15) {
    pressure = 'bid-heavy';
  } else if (imbalanceRatio <= -0.15) {
    pressure = 'ask-heavy';
  }

  return {
    exchange: book.exchange,
    symbol: book.symbol,
    market: book.market,
    levelsEvaluated: Math.max(topBids.length, topAsks.length),
    bidDepthUsd: round(bidDepthUsd, 2),
    askDepthUsd: round(askDepthUsd, 2),
    totalDepthUsd: round(totalDepthUsd, 2),
    imbalanceRatio: round(imbalanceRatio, 4),
    weightedMidPrice,
    spreadBps: book.spreadBps,
    pressure,
  };
}

export function summariseCrossExchangeSpread(
  comparison: ComparePricesResult,
): CrossExchangeSpreadSummary {
  const validTickers = comparison.tickers.filter(
    (t) => Number.isFinite(t.bestBid) && Number.isFinite(t.bestAsk) && t.bestBid > 0 && t.bestAsk > 0,
  );

  if (validTickers.length === 0) {
    return {
      symbol: comparison.symbol,
      venueCount: 0,
      medianMidPrice: null,
      cheapestAskExchange: null,
      cheapestAskPrice: null,
      richestBidExchange: null,
      richestBidPrice: null,
      arbitrageEdgeBps: null,
      crossExchangeSpreadBps: comparison.crossExchangeSpreadBps,
      deviations: [],
      fetchedAt: comparison.fetchedAt,
    };
  }

  let cheapestAsk = validTickers[0];
  let richestBid = validTickers[0];

  for (const ticker of validTickers) {
    if (ticker.bestAsk < cheapestAsk.bestAsk) {
      cheapestAsk = ticker;
    }
    if (ticker.bestBid > richestBid.bestBid) {
      richestBid = ticker;
    }
  }

  const medMid = median(validTickers.map((t) => t.midPrice));
  const arbitrageEdgeBps =
    cheapestAsk.bestAsk > 0
      ? round(((richestBid.bestBid - cheapestAsk.bestAsk) / cheapestAsk.bestAsk) * 10_000, 4)
      : null;

  const deviations: ExchangeDeviation[] = validTickers
    .map((ticker) => ({
      exchange: ticker.exchange,
      midPrice: round(ticker.midPrice, 6),
      deviationBps:
        medMid && medMid > 0
          ? round(((ticker.midPrice - medMid) / medMid) * 10_000, 4)
          : 0,
      spreadBps: ticker.spreadBps,
    }))
    .sort((a, b) => Math.abs(b.deviationBps) - Math.abs(a.deviationBps));

  return {
    symbol: comparison.symbol,
    venueCount: validTickers.length,
    medianMidPrice: medMid !== null ? round(medMid, 6) : null,
    cheapestAskExchange: cheapestAsk.exchange,
    cheapestAskPrice: cheapestAsk.bestAsk,
    richestBidExchange: richestBid.exchange,
    richestBidPrice: richestBid.bestBid,
    arbitrageEdgeBps,
    crossExchangeSpreadBps: comparison.crossExchangeSpreadBps,
    deviations,
    fetchedAt: comparison.fetchedAt,
  };
}

export function rankHyperliquidFundingExtremes(
  perps: readonly HyperliquidPerp[],
  topN = 5,
): FundingExtremes {
  const limit = Math.max(1, Math.floor(topN));
  if (perps.length === 0) {
    return {
      evaluatedCount: 0,
      meanAprPercent: null,
      medianAprPercent: null,
      totalOpenInterestUsd: 0,
      highestPositive: [],
      mostNegative: [],
    };
  }

  const aprs = perps.map((p) => p.fundingAprPercent);
  const meanApr = aprs.reduce((sum, v) => sum + v, 0) / aprs.length;
  const medApr = median(aprs);
  const totalOpenInterestUsd = perps.reduce((sum, p) => sum + p.openInterestUsd, 0);

  const highestPositive = [...perps]
    .sort((a, b) => b.fundingAprPercent - a.fundingAprPercent)
    .slice(0, limit);

  const mostNegative = [...perps]
    .sort((a, b) => a.fundingAprPercent - b.fundingAprPercent)
    .slice(0, limit);

  return {
    evaluatedCount: perps.length,
    meanAprPercent: round(meanApr, 4),
    medianAprPercent: medApr !== null ? round(medApr, 4) : null,
    totalOpenInterestUsd: round(totalOpenInterestUsd, 2),
    highestPositive,
    mostNegative,
  };
}
