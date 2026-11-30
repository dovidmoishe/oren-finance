import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';
import type {
  PostBasketRequest,
  PostBasketResponse,
  PostExecutionConfirmRequest,
  PostExecutionConfirmResponse,
  PostExecutionPrepareRequest,
  PostExecutionPrepareResponse,
  PostExecutionQuoteResponse,
} from '../../types/api';
import type {
  PreparedBasketPurchase,
  QuoteRequest,
  TradeIntent,
} from '../../types/execution';
import type {
  LimitOrderIntent,
  LimitOrderProposal,
  LimitOrderRecord,
  PreparedLimitCancel,
  PreparedLimitOrder,
} from '../../types/limit-order';
import type { TradeSide } from '../../types/quote';
import type { LimitZoneBasis } from '../../types/analysis';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { Public } from '../auth/public.decorator';
import { ExecutionService } from './execution.service';
import { publicQuote } from './swap-terms';

/** Accepts either TradeIntent or mint-level QuoteRequest fields. */
class ExecutionQuoteDto {
  // Accepted for older browser clients; manual subsidy provenance is retired.
  @IsOptional()
  @IsIn(['agent'])
  reviewOrigin?: 'agent';

  @IsIn(['buy', 'sell'])
  side!: TradeSide;

  @IsOptional()
  @IsString()
  assetId?: string;

  @IsOptional()
  @IsString()
  ticker?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  amountUsd?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  amount?: number;

  @IsOptional()
  @IsString()
  preferredMint?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  slippageBps?: number;

  @IsOptional()
  @IsString()
  inputMint?: string;

  @IsOptional()
  @IsString()
  outputMint?: string;

  @IsOptional()
  @IsString()
  wallet?: string;

  @IsOptional()
  @IsBoolean()
  autoRefresh?: boolean;
}

class ExecutionPrepareDto implements PostExecutionPrepareRequest {
  @IsString()
  @MinLength(1)
  quoteId!: string;

  @IsString()
  @MinLength(32)
  wallet!: string;
}

class ExecutionConfirmDto implements PostExecutionConfirmRequest {
  @IsOptional()
  @IsString()
  @MinLength(1)
  executionId?: string;

  @IsString()
  @MinLength(1)
  quoteId!: string;

  @IsString()
  @MinLength(32)
  wallet!: string;

  @IsString()
  @MinLength(1)
  signature!: string;
}

class BasketCandidateDto {
  @IsString()
  @MinLength(1)
  assetId!: string;

  @IsString()
  @MinLength(1)
  ticker!: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsNumber()
  @Min(0)
  opportunityScore!: number;
}

class BasketCreateDto implements PostBasketRequest {
  @IsNumber()
  @Min(0.000001)
  amountUsd!: number;

  @IsString()
  @MinLength(1)
  prompt!: string;

  @IsOptional()
  @IsString()
  wallet?: string;

  @IsOptional()
  candidates?: BasketCandidateDto[];
}

class BasketPrepareDto {
  @IsString()
  @MinLength(1)
  basketId!: string;

  @IsString()
  @MinLength(32)
  wallet!: string;
}

class LimitOrderProposeDto implements LimitOrderIntent {
  @IsIn(['buy', 'sell'])
  side!: TradeSide;

  @IsOptional()
  @IsString()
  assetId?: string;

  @IsString()
  @MinLength(1)
  ticker!: string;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  amountUsd?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  amount?: number;

  @IsNumber()
  @Min(0.000001)
  limitPriceUsd!: number;

  @IsOptional()
  @IsString()
  preferredMint?: string;

  @IsOptional()
  @IsNumber()
  expiredAt?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  slippageBps?: number;

  @IsOptional()
  @IsString()
  wallet?: string;

  @IsOptional()
  @IsString()
  basis?: LimitZoneBasis;
}

class LimitOrderPrepareDto {
  @IsString()
  @MinLength(1)
  proposalId!: string;

  @IsString()
  @MinLength(32)
  wallet!: string;
}

class LimitOrderConfirmDto {
  @IsString()
  @MinLength(1)
  proposalId!: string;

  @IsString()
  @MinLength(32)
  wallet!: string;

  @IsString()
  @MinLength(1)
  signature!: string;

  @IsOptional()
  @IsString()
  orderKey?: string;
}

class LimitOrderCancelPrepareDto {
  @IsString()
  @MinLength(1)
  orderKey!: string;

  @IsString()
  @MinLength(32)
  wallet!: string;
}

class LimitOrderCancelConfirmDto {
  @IsString()
  @MinLength(1)
  orderKey!: string;

  @IsString()
  @MinLength(32)
  wallet!: string;

  @IsString()
  @MinLength(1)
  signature!: string;
}

@Controller('execution')
export class ExecutionController {
  constructor(private readonly execution: ExecutionService) {}

  // Public: prices a trade from public quotes; nothing is signed or stored per user.
  @Public()
  @Post('quote')
  async quote(
    @Body() body: ExecutionQuoteDto,
  ): Promise<PostExecutionQuoteResponse> {
    // Route payloads (instructions, lookup tables) stay server-side, keyed
    // by quote id in the QuoteCache; clients only ever send the id back.
    return publicQuote(
      await this.execution.getQuote(body as TradeIntent | QuoteRequest),
    );
  }

  @Post('prepare')
  prepare(
    @CurrentSession() session: AuthSession,
    @Body() body: ExecutionPrepareDto,
  ): Promise<PostExecutionPrepareResponse> {
    session.requireWallet(body.wallet);
    // The signed-in account is recorded so weekly rewards can attribute the fill.
    return this.execution.prepare(body, 'direct', session.userId);
  }

  @Post('confirm')
  confirm(
    @CurrentSession() session: AuthSession,
    @Body() body: ExecutionConfirmDto,
  ): Promise<PostExecutionConfirmResponse> {
    session.requireWallet(body.wallet);
    return this.execution.confirm(body, session.userId);
  }

  /** Only the wallet that ran the trade can read its status; others get 404. */
  @Get(':executionId/status')
  status(
    @CurrentSession() session: AuthSession,
    @Param('executionId') executionId: string,
  ) {
    return this.execution.getExecutionStatus(executionId, (wallet) =>
      session.ownsWallet(wallet),
    );
  }

  // Public: splits an amount across stocks from public quotes; held in memory, unsigned.
  @Public()
  @Post('basket')
  basket(@Body() body: BasketCreateDto): Promise<PostBasketResponse> {
    return this.execution.createBasket({
      ...body,
      candidates: body.candidates,
    });
  }

  @Post('basket/prepare')
  prepareBasket(
    @CurrentSession() session: AuthSession,
    @Body() body: BasketPrepareDto,
  ): Promise<PreparedBasketPurchase> {
    session.requireWallet(body.wallet);
    return this.execution.prepareBasketPurchase(body);
  }

  // Public: prices a limit order proposal; held in memory and signed only after prepare.
  @Public()
  @Post('limit-order')
  proposeLimitOrder(
    @Body() body: LimitOrderProposeDto,
  ): Promise<LimitOrderProposal> {
    return this.execution.proposeLimitOrder(body);
  }

  @Post('limit-order/prepare')
  prepareLimitOrder(
    @CurrentSession() session: AuthSession,
    @Body() body: LimitOrderPrepareDto,
  ): Promise<PreparedLimitOrder> {
    session.requireWallet(body.wallet);
    return this.execution.prepareLimitOrder(body, session.userId);
  }

  @Post('limit-order/confirm')
  confirmLimitOrder(
    @CurrentSession() session: AuthSession,
    @Body() body: LimitOrderConfirmDto,
  ) {
    session.requireWallet(body.wallet);
    return this.execution.confirmLimitOrder(body);
  }

  /** `:wallet` stays in the URL for compatibility; it must be the caller's own. */
  @Get('limit-orders/:wallet')
  listLimitOrders(
    @CurrentSession() session: AuthSession,
    @Param('wallet') wallet: string,
    @Query('includeHistory') includeHistory?: string,
  ): Promise<LimitOrderRecord[]> {
    session.requireWallet(wallet);
    return this.execution.listLimitOrders(wallet, {
      includeHistory: includeHistory === 'true' || includeHistory === '1',
    });
  }

  @Post('limit-order/prepare-cancel')
  prepareCancelLimitOrder(
    @CurrentSession() session: AuthSession,
    @Body() body: LimitOrderCancelPrepareDto,
  ): Promise<PreparedLimitCancel> {
    session.requireWallet(body.wallet);
    return this.execution.prepareCancelLimitOrder(body);
  }

  @Post('limit-order/confirm-cancel')
  confirmCancelLimitOrder(
    @CurrentSession() session: AuthSession,
    @Body() body: LimitOrderCancelConfirmDto,
  ) {
    session.requireWallet(body.wallet);
    return this.execution.confirmCancelLimitOrder(body);
  }
}
