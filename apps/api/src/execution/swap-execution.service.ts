import { assertFinancialExecutionEnabled } from '../config/deployment';
import { BadRequestException, Injectable } from '@nestjs/common';
import type {
  PostExecutionConfirmResponse,
  PostExecutionPrepareRequest,
} from '../../types/api';
import type {
  ExecutionFeature,
  PreparedTransaction,
} from '../../types/execution';
import type { Quote } from '../../types/quote';
import {
  ExecutionNotFoundError,
  PriceMovedError,
} from '../common/errors/provider.errors';
import { stampQuoteMarketSession } from '../market/us-market-session';
import {
  ExecutionRepository,
  type InsertExecutionInput,
} from './execution.repository';
import { assertSignedPreparedTransaction } from './onchain-transaction';
import { QuoteCache } from './quote-cache';
import { SwapRouter } from './swap-router';
import { rawIn, type ReviewedTerms, type SwapExpectation } from './swap-terms';
import { assertWallet } from './wallet-input';

export interface PreparedSwap {
  prepared: PreparedTransaction;
  quote: Quote;
  expectation?: SwapExpectation;
}

/** Prepare, confirm and look up direct swaps (executions rows). */
@Injectable()
export class SwapExecutionService {
  constructor(
    private readonly router: SwapRouter,
    private readonly cache: QuoteCache,
    private readonly repository: ExecutionRepository,
  ) {}

  /** Build from a fresh quote under the immutable reviewed floor and input cap. */
  async prepareFreshQuote(input: {
    quote: Quote;
    wallet: string;
    assetId: string;
    stockMint: string;
    side: 'buy' | 'sell';
    maxInRaw: string;
    reviewed: ReviewedTerms;
    quoteMaxAgeMs: number;
  }): Promise<PreparedSwap> {
    assertFinancialExecutionEnabled();
    const wallet = assertWallet(input.wallet);
    if (!freshQuoteMatches(input))
      throw new BadRequestException('Prepared trade terms changed');
    const routed = await this.router.prepare(
      input.quote,
      wallet,
      input.reviewed,
    );
    if (!routedQuoteMatches(routed.quote, input))
      throw new BadRequestException('Prepared trade terms changed');
    const row = await this.repository.insert(
      executionInsert(routed.quote, wallet, 'agent', routed.prepared),
    );
    return {
      prepared: { ...routed.prepared, executionId: row.id },
      quote: routed.quote,
      expectation: routed.expectation,
    };
  }

  async prepare(
    input: PostExecutionPrepareRequest,
    featureSource: ExecutionFeature = 'direct',
    rewardUserId?: string,
  ): Promise<PreparedTransaction> {
    assertFinancialExecutionEnabled();
    const result = await this.prepareWithQuote(
      input,
      featureSource,
      rewardUserId,
    );
    return result.prepared;
  }

  /**
   * Prepare a swap and return the exact quote that will execute alongside
   * its transaction. Callers that show terms to the user (approvals, basket
   * legs) must use this quote, never re-read the shared cache.
   */
  async prepareWithQuote(
    input: PostExecutionPrepareRequest,
    featureSource: ExecutionFeature = 'direct',
    rewardUserId?: string,
  ): Promise<PreparedSwap> {
    assertFinancialExecutionEnabled();
    const wallet = assertWallet(input.wallet);
    if (!input.quoteId?.trim()) {
      throw new BadRequestException('quoteId is required');
    }

    const entry = this.cache.get(input.quoteId);
    // The router may refresh a Titan route or fall back to the cached
    // Jupiter quote, but never below the terms first reviewed for this id.
    let routed: Awaited<ReturnType<SwapRouter['prepare']>>;
    try {
      routed = await this.router.prepare(entry.quote, wallet, entry.reviewed);
    } catch (err) {
      // Keep the Jupiter alternative server-side so the client can start a
      // fresh review for it by id. It carries its own reviewed terms.
      if (err instanceof PriceMovedError && err.alternativeQuote) {
        this.cache.set(err.alternativeQuote as Quote); // server-built full quote
      }
      throw err;
    }
    const { prepared, quote, expectation } = routed;
    stampQuoteMarketSession(quote);
    if (quote !== entry.quote) this.cache.replace(quote);

    // Persist the quote id and exact bytes so confirm works on any instance.
    const row = await this.repository.insert({
      ...executionInsert(quote, wallet, featureSource, prepared),
      rewardUserId,
    });

    this.cache.attachExecution(quote.id, row.id, wallet, prepared.transaction);
    return {
      prepared: { ...prepared, executionId: row.id },
      quote,
      expectation,
    };
  }

  async confirm(
    input: {
      executionId?: string;
      quoteId: string;
      wallet: string;
      signature: string;
    },
    confirmedUserId?: string,
  ): Promise<PostExecutionConfirmResponse> {
    assertFinancialExecutionEnabled();
    const wallet = assertWallet(input.wallet);
    if (!input.quoteId?.trim()) {
      throw new BadRequestException('quoteId is required');
    }
    if (!input.signature?.trim()) {
      throw new BadRequestException('signature is required');
    }

    const pending = await this.pendingExecution(input.quoteId, wallet);
    if (!pending) {
      throw new ExecutionNotFoundError(
        `No pending execution for quote ${input.quoteId}`,
      );
    }
    const requestedId = input.executionId?.trim();
    if (requestedId && requestedId !== pending.executionId) {
      throw new BadRequestException(
        'executionId does not match the prepared quote',
      );
    }
    const signature = input.signature.trim();
    // The signature has to be for this prepared message. Another confirmed
    // transaction cannot be attached, including one submitted before approval
    // tracks the real signature.
    assertSignedPreparedTransaction(pending.transaction, signature, wallet);

    const submitted = await this.repository.submitAndEnqueue({
      executionId: pending.executionId,
      walletAddress: wallet,
      transactionSignature: signature,
      confirmedUserId,
    });
    if (!submitted) {
      throw new ExecutionNotFoundError(
        `Execution not found: ${pending.executionId}`,
      );
    }

    this.cache.delete(input.quoteId);

    return {
      executionId: pending.executionId,
      quoteId: input.quoteId,
      wallet,
      signature,
      status: 'submitted',
      trackingStatus: 'pending',
    };
  }

  /**
   * `ownsWallet` comes from the caller's session. Another wallet's execution reads
   * as not found, so ids cannot be probed.
   */
  async getExecutionStatus(
    executionId: string,
    ownsWallet: (wallet: string) => boolean,
  ) {
    const row = await this.repository.findById(executionId);
    if (!row || !ownsWallet(row.walletAddress))
      throw new ExecutionNotFoundError(`Execution not found: ${executionId}`);
    return {
      executionId: row.id,
      signature: row.transactionSignature ?? undefined,
      status: row.status,
      submittedAt: row.submittedAt ?? undefined,
    };
  }

  /**
   * The prepared transaction for this quote and wallet. The in-memory cache
   * is a fast path; the executions row is the record, so a restart or a
   * second API instance can still confirm.
   */
  private async pendingExecution(quoteId: string, wallet: string) {
    const cached = this.cache.getPendingExecution(quoteId);
    if (cached?.transaction && cached.wallet === wallet) return cached;
    const row = await this.repository.findPreparedByQuote(quoteId, wallet);
    if (!row?.preparedTransaction) return null;
    return {
      executionId: row.id,
      wallet: row.walletAddress,
      transaction: row.preparedTransaction,
    };
  }
}

function freshQuoteMatches(input: {
  quote: Quote;
  assetId: string;
  stockMint: string;
  side: 'buy' | 'sell';
  maxInRaw: string;
  quoteMaxAgeMs: number;
}): boolean {
  const quotedIn = rawIn(input.quote);
  return (
    input.quote.assetId === input.assetId &&
    input.quote.variant.mint === input.stockMint &&
    input.quote.side === input.side &&
    input.quote.expiresAt > new Date() &&
    Date.now() - input.quote.quotedAt.getTime() <= input.quoteMaxAgeMs &&
    /^\d+$/.test(input.maxInRaw) &&
    !!quotedIn &&
    BigInt(quotedIn) <= BigInt(input.maxInRaw)
  );
}

function routedQuoteMatches(
  quote: Quote,
  input: {
    assetId: string;
    stockMint: string;
    side: 'buy' | 'sell';
    maxInRaw: string;
  },
): boolean {
  const actualIn = rawIn(quote);
  return (
    quote.assetId === input.assetId &&
    quote.variant.mint === input.stockMint &&
    quote.side === input.side &&
    !!actualIn &&
    BigInt(actualIn) <= BigInt(input.maxInRaw)
  );
}

function executionInsert(
  quote: Quote,
  wallet: string,
  featureSource: ExecutionFeature,
  prepared: { transaction: string },
): InsertExecutionInput {
  return {
    walletAddress: wallet,
    type: quote.side === 'buy' ? 'stock_purchase' : 'stock_sale',
    assetId: quote.assetId,
    ticker: quote.ticker,
    tokenMint: quote.variant.mint,
    inputAsset: quote.inputMint,
    outputAsset: quote.outputMint,
    amount: quote.side === 'buy' ? quote.outputAmount : quote.inputAmount,
    amountUsd: quote.amountUsd,
    provider: quote.provider,
    ...(quote.platformFee ? { platformFee: quote.platformFee } : {}),
    featureSource,
    status: 'awaiting_signature',
    quoteId: quote.id,
    preparedTransaction: prepared.transaction,
  };
}
