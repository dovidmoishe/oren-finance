import { HttpException, Injectable, Logger } from '@nestjs/common';
import { PAPER_MODEL } from '../../../types/paper';
import type { TokenizedEquity } from '../../../types/equity';
import { positiveUiNumberToRaw, rawToUiNumber } from '../../common/amount';
import { USDC_DECIMALS } from '../../config/constants';
import { TokensService } from '../../tokens/tokens.service';
import { PaperService, paperVariant } from '../paper.service';
import { holdingValue, sellQuantity, type PaperOrderFill } from './paper-fill';
import {
  InsufficientPaperCashError,
  NoPaperHoldingError,
  PaperOrderLimitError,
  PaperQuoteUnavailableError,
  PaperStockUnsupportedError,
} from './paper-order.errors';
import {
  PAPER_ORDERS_PER_DAY,
  PaperOrdersRepository,
  type PaperHoldingRow,
  type PaperOrderRow,
} from './paper-orders.repository';

/** Smallest paper buy, so the fixed fee is never most of the order. */
export const MIN_PAPER_BUY_USD = 1;
export const MAX_PAPER_BUY_USD = 100_000;

export type PaperOrderRequest =
  | {
      side: 'buy';
      assetId: string;
      amountUsd: number;
      idempotencyKey?: string;
    }
  | {
      side: 'sell';
      assetId: string;
      /** Whole percent of the holding to sell, 1 to 100. */
      percent: number;
      idempotencyKey?: string;
    };

/** What an order asks for, stored with its key so a reused key must ask the same. */
export function paperRequestKey(request: PaperOrderRequest): string {
  return request.side === 'buy'
    ? `buy:${request.assetId}:${positiveUiNumberToRaw(request.amountUsd, USDC_DECIMALS, 'floor')}`
    : `sell:${request.assetId}:${request.percent}`;
}

type Variant = Pick<TokenizedEquity, 'decimals' | 'uiMultiplier'>;

const usd = (raw: bigint | string) =>
  `$${rawToUiNumber(raw, USDC_DECIMALS).toFixed(2)}`;
const usdNumber = (raw: bigint | string) => rawToUiNumber(raw, USDC_DECIMALS);

/** Shares as the user sees them: raw / 10^decimals, times any scaled-UI multiplier. */
function shares(
  raw: bigint | string,
  variant: Variant | undefined,
): number | null {
  if (variant?.decimals === undefined) return null;
  return rawToUiNumber(raw, variant.decimals) * (variant.uiMultiplier ?? 1);
}

/**
 * Paper orders for one user: market buys and sells filled at live
 * market quotes under the paper cost model, in a virtual account that starts with
 * 10,000 USD. Nothing here holds a wallet, signs or moves real money.
 */
@Injectable()
export class PaperOrdersService {
  private readonly log = new Logger(PaperOrdersService.name);

  constructor(
    private readonly repo: PaperOrdersRepository,
    private readonly paper: PaperService,
    private readonly tokens: TokensService,
  ) {}

  async place(owner: string, request: PaperOrderRequest) {
    const requestKey = paperRequestKey(request);
    if (request.idempotencyKey) {
      const earlier = await this.repo.findByKey(
        owner,
        request.idempotencyKey,
        requestKey,
      );
      if (earlier) {
        const [view] = await this.views([earlier]);
        return { ...view, replayed: true };
      }
    }
    // Cheap refusals before spending a quote; the fill checks both again under lock.
    if ((await this.repo.ordersToday(owner)) >= PAPER_ORDERS_PER_DAY)
      throw new PaperOrderLimitError(PAPER_ORDERS_PER_DAY);
    const equity = await this.tokens.getStock(request.assetId);
    if (equity.id !== request.assetId) throw new PaperStockUnsupportedError();
    const held = await this.repo.holdingForAsset(owner, equity.id);

    let mint: string;
    let amount: bigint;
    let sizedFromRaw: bigint | undefined;
    if (request.side === 'buy') {
      // Add to the mint already held, so one stock stays one holding.
      const variant = paperVariant(equity, held?.mint);
      if (!variant) throw new PaperStockUnsupportedError();
      mint = variant.mint;
      amount = positiveUiNumberToRaw(request.amountUsd, USDC_DECIMALS, 'floor');
      const account = await this.repo.account(owner);
      const cash = BigInt(account?.cashUsdcRaw ?? PAPER_MODEL.startingUsdcRaw);
      if (amount + BigInt(PAPER_MODEL.fixedCostUsdcRaw) > cash)
        throw new InsufficientPaperCashError(
          `Not enough paper cash: ${usd(cash)} available.`,
        );
    } else {
      if (!held) throw new NoPaperHoldingError(equity.ticker);
      mint = held.mint;
      sizedFromRaw = BigInt(held.quantityRaw);
      amount = sellQuantity(sizedFromRaw, request.percent);
    }

    const terms = await this.quote(mint, request.side, amount);
    const variant = equity.variants.find((v) => v.mint === mint);
    const { order, replayed } = await this.repo.fill({
      owner,
      side: request.side,
      assetId: equity.id,
      ticker: equity.ticker,
      mint,
      idempotencyKey: request.idempotencyKey,
      requestKey,
      sizedFromRaw,
      terms,
      explain: (fill) =>
        explainFill(request.side, equity.ticker, fill, variant),
    });
    return { ...orderView(order, variant), replayed };
  }

  /** The account with each holding valued at a live sell quote; unknown stays null. */
  async account(owner: string) {
    const { account, holdings } = await this.repo.snapshot(owner);
    const cash = BigInt(account?.cashUsdcRaw ?? PAPER_MODEL.startingUsdcRaw);
    const starting = BigInt(
      account?.startingUsdcRaw ?? PAPER_MODEL.startingUsdcRaw,
    );
    const valued = await Promise.all(holdings.map((h) => this.value(h)));
    const allValued = valued.every((h) => h.valueUsdcRaw !== null);
    const total = allValued
      ? valued.reduce((sum, h) => sum + (h.valueUsdcRaw ?? 0n), cash)
      : null;
    return {
      opened: Boolean(account),
      costModel: PAPER_MODEL.version,
      cashUsd: usdNumber(cash),
      startingUsd: usdNumber(starting),
      totalValueUsd: total === null ? null : usdNumber(total),
      changeSinceStartUsd: total === null ? null : usdNumber(total - starting),
      holdings: valued.map((h) => ({
        assetId: h.holding.assetId,
        ticker: h.holding.ticker,
        shares: h.shares,
        costUsd: usdNumber(h.holding.costUsdcRaw),
        valueUsd: h.valueUsdcRaw === null ? null : usdNumber(h.valueUsdcRaw),
      })),
      valuedAt: new Date().toISOString(),
    };
  }

  async orders(owner: string) {
    return this.views(await this.repo.orders(owner));
  }

  /** Orders with share counts from each stock's token decimals; unknown stays null. */
  private async views(orders: PaperOrderRow[]) {
    const variants = new Map<string, Variant | undefined>();
    for (const assetId of new Set(orders.map((o) => o.assetId))) {
      try {
        const equity = await this.tokens.getStock(assetId);
        for (const v of equity.variants) variants.set(v.mint, v);
      } catch (error) {
        // Documented fallback: shares show as null when the stock can't be read.
        this.log.warn({
          msg: 'Paper order stock could not be read',
          assetId,
          error: error instanceof Error ? error.name : 'Error',
        });
      }
    }
    return orders.map((o) => orderView(o, variants.get(o.mint)));
  }

  private async value(holding: PaperHoldingRow) {
    let variant: TokenizedEquity | undefined;
    let valueUsdcRaw: bigint | null = null;
    try {
      const equity = await this.tokens.getStock(holding.assetId);
      variant = equity.variants.find((v) => v.mint === holding.mint);
      // A read: valuations take the background lane, never orders' priority one.
      const terms = await this.paper.route(
        holding.mint,
        'sell',
        BigInt(holding.quantityRaw),
        'background',
      );
      valueUsdcRaw = holdingValue(terms);
    } catch (error) {
      // Documented fallback: an unpriced holding shows as unknown, never 0.
      this.log.warn({
        msg: 'Paper holding could not be valued',
        assetId: holding.assetId,
        error: error instanceof Error ? error.name : 'Error',
      });
    }
    return {
      holding,
      shares: shares(holding.quantityRaw, variant),
      valueUsdcRaw,
    };
  }

  private async quote(mint: string, side: 'buy' | 'sell', amount: bigint) {
    try {
      return await this.paper.route(mint, side, amount, 'priority');
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.log.warn({
        msg: 'Paper order quote failed',
        mint,
        side,
        error: error instanceof Error ? error.message : 'Error',
      });
      throw new PaperQuoteUnavailableError();
    }
  }
}

/** What happened, from the fill's own numbers. */
export function explainFill(
  side: 'buy' | 'sell',
  ticker: string,
  fill: PaperOrderFill,
  variant?: Variant,
): string {
  const qty = shares(side === 'buy' ? fill.outputRaw : fill.inputRaw, variant);
  const what = qty === null ? ticker : `${qty.toFixed(4)} ${ticker}`;
  const terms = `at a live market quote, less a ${PAPER_MODEL.costAllowanceBps} bp cost allowance and a ${usd(fill.feeUsdcRaw)} fee`;
  return side === 'buy'
    ? `Paper bought ${what} for ${usd(fill.inputRaw)} ${terms}.`
    : `Paper sold ${what} for ${usd(fill.outputRaw)} ${terms}; ${usd(fill.cashDeltaRaw)} went to cash.`;
}

function orderView(order: PaperOrderRow, variant?: Variant) {
  const buy = order.side === 'buy';
  return {
    orderId: order.id,
    side: order.side,
    assetId: order.assetId,
    ticker: order.ticker,
    usd: usdNumber(buy ? order.inputRaw : order.outputRaw),
    shares: shares(buy ? order.outputRaw : order.inputRaw, variant),
    feeUsd: usdNumber(order.feeUsdcRaw),
    cashAfterUsd: usdNumber(order.cashAfterUsdcRaw),
    explanation: order.explanation,
    filledAt: order.createdAt.toISOString(),
  };
}
