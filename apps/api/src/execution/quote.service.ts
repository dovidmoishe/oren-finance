import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { QuoteRequest, TradeIntent } from '../../types/execution';
import type { Quote } from '../../types/quote';
import type { TokenizedEquity } from '../../types/equity';
import {
  DEFAULT_SLIPPAGE_BPS,
  USDC_DECIMALS,
  USDC_MINT,
} from '../config/constants';
import { TokensNotFoundError } from '../common/errors/provider.errors';
import { stampQuoteMarketSession } from '../market/us-market-session';
import { TokensService } from '../tokens/tokens.service';
import { QuoteCache } from './quote-cache';
import { SwapRouter } from './swap-router';
import { VariantSelector, scaledSellAmount } from './variant-selector';

/** Executable quotes for stocks (by ticker/asset) and raw mint pairs. */
@Injectable()
export class QuoteService {
  private readonly logger = new Logger(QuoteService.name);

  constructor(
    private readonly router: SwapRouter,
    private readonly selector: VariantSelector,
    private readonly cache: QuoteCache,
    private readonly tokens: TokensService,
  ) {}

  async getQuote(body: TradeIntent | QuoteRequest): Promise<Quote> {
    if (!body?.side || (body.side !== 'buy' && body.side !== 'sell')) {
      throw new BadRequestException('side must be "buy" or "sell"');
    }
    if (isQuoteRequest(body)) return this.quoteFromMints(body);

    assertTradeIntent(body);
    const { quote } = await this.selector.selectAndQuote(
      body,
      false,
      !body.jupiterOnly,
    );
    stampQuoteMarketSession(quote);
    this.cache.set(quote);
    return quote;
  }

  /** Fresh route for the mint fixed in an MCP intent; never reads QuoteCache. */
  async getQuoteForMint(
    intent: TradeIntent & { preferredMint: string },
  ): Promise<Quote> {
    if (!intent.assetId || !intent.preferredMint)
      throw new BadRequestException('Exact stock and mint are required');
    const { quote } = await this.selector.selectAndQuote(intent, true);
    stampQuoteMarketSession(quote);
    if (
      quote.assetId !== intent.assetId ||
      quote.variant.mint !== intent.preferredMint
    )
      throw new BadRequestException('Prepared stock variant is unavailable');
    return quote;
  }

  /** The catalog stock for an asset id, or the best ticker search match. */
  async resolveEquity(assetId: string | undefined, ticker: string | undefined) {
    if (assetId) return this.tokens.getStock(assetId);
    const q = ticker?.trim();
    if (!q) throw new TokensNotFoundError('ticker or assetId is required');
    const results = await this.tokens.searchStocks(q);
    const exact = results.find(
      (equity) => equity.ticker.toUpperCase() === q.toUpperCase(),
    );
    if (exact) return exact;
    if (results[0]) return results[0];
    throw new TokensNotFoundError(`Stock not found: ${q}`);
  }

  private async quoteFromMints(req: QuoteRequest): Promise<Quote> {
    assertMintRequest(req);
    const stockMint = req.side === 'buy' ? req.outputMint : req.inputMint;
    const stock = await this.resolveMintStock(stockMint, req);
    const variant = await this.selector.withDecimals(stock.variant);
    const decimals = pairDecimals(req, variant);

    const quote = await this.router.quote({
      side: req.side,
      assetId: stock.assetId,
      ticker: stock.ticker,
      variant,
      inputMint: req.inputMint,
      outputMint: req.outputMint,
      inputSymbol: req.inputMint === USDC_MINT ? 'USDC' : variant.symbol,
      outputSymbol: req.outputMint === USDC_MINT ? 'USDC' : variant.symbol,
      inputDecimals: decimals.input,
      outputDecimals: decimals.output,
      amountUi:
        req.inputMint === stockMint && req.inputMint !== USDC_MINT
          ? scaledSellAmount(req.amount, decimals.input, variant.uiMultiplier)
          : req.amount,
      // A sell to USDC is valued from its quoted output below.
      amountUsd:
        req.inputMint !== USDC_MINT && req.outputMint === USDC_MINT
          ? 0
          : req.amount,
      slippageBps: req.slippageBps ?? DEFAULT_SLIPPAGE_BPS,
      wallet: req.wallet,
      reviewedTrade: true,
    });

    if (req.side === 'sell' && quote.amountUsd === 0) {
      quote.amountUsd = quote.outputAmount;
    }
    stampQuoteMarketSession(quote);
    this.cache.set(quote);
    return quote;
  }

  /**
   * Catalog identity for a quoted mint. An unknown mint, or a Tokens API
   * failure, quotes under placeholders: the route is still exact, only the
   * labels are generic.
   */
  private async resolveMintStock(
    stockMint: string,
    req: QuoteRequest,
  ): Promise<{ assetId: string; ticker: string; variant: TokenizedEquity }> {
    const placeholder: TokenizedEquity = {
      mint: stockMint,
      symbol: req.ticker ?? 'TOKEN',
      name: req.ticker ?? 'TOKEN',
      tradable: true,
    };
    const fallback = {
      assetId: req.assetId ?? 'unknown',
      ticker: req.ticker ?? 'UNKNOWN',
      variant: placeholder,
    };
    let equity: Awaited<ReturnType<TokensService['resolveMint']>>;
    try {
      equity = await this.tokens.resolveMint(stockMint);
    } catch (error) {
      this.logger.warn(
        `Mint lookup failed; quoting with placeholders: mint=${stockMint} error=${error instanceof Error ? error.name : 'Error'}`,
      );
      return fallback;
    }
    if (!equity) return fallback;
    return {
      assetId: equity.id,
      ticker: equity.ticker,
      variant: equity.variants.find((v) => v.mint === stockMint) ?? {
        ...placeholder,
        symbol: equity.ticker,
        name: equity.name,
      },
    };
  }
}

function isQuoteRequest(
  body: TradeIntent | QuoteRequest,
): body is QuoteRequest {
  return (
    typeof (body as QuoteRequest).inputMint === 'string' &&
    typeof (body as QuoteRequest).outputMint === 'string'
  );
}

function assertTradeIntent(intent: TradeIntent) {
  if (!intent.ticker && !intent.assetId) {
    throw new BadRequestException('ticker or assetId is required');
  }
  if (intent.side === 'buy') {
    if (intent.amountUsd === undefined || intent.amountUsd <= 0) {
      throw new BadRequestException('amountUsd must be > 0 for buys');
    }
  } else if (intent.amount === undefined || intent.amount <= 0) {
    throw new BadRequestException('amount must be > 0 for sells');
  }
}

function assertMintRequest(req: QuoteRequest) {
  if (!req.inputMint || !req.outputMint) {
    throw new BadRequestException('inputMint and outputMint are required');
  }
  if (req.amount === undefined || req.amount <= 0) {
    throw new BadRequestException('amount must be > 0');
  }
}

/** USDC is fixed at 6; the stock side uses its resolved decimals. */
export function pairDecimals(
  req: Pick<QuoteRequest, 'inputMint' | 'outputMint'>,
  variant: TokenizedEquity,
) {
  const stock = variant.decimals ?? USDC_DECIMALS;
  return {
    input: req.inputMint === USDC_MINT ? USDC_DECIMALS : stock,
    output: req.outputMint === USDC_MINT ? USDC_DECIMALS : stock,
  };
}
