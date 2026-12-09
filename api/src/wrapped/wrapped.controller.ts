import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import type { Request } from 'express';
import type { WrappedKind } from '../../types/wrapped';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { Public } from '../auth/public.decorator';
import { clientIp } from '../common/rate-limit';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import { WrappedService } from './wrapped.service';

class CreateWrappedDto {
  /** Checked as an address, and as the caller's own, by the service. */
  @IsString({ message: 'Pick a wallet.' })
  wallet!: string;

  /** An unknown zone falls back to UTC. */
  @IsOptional()
  @IsString()
  timeZone?: string;
}

class LookupWrappedDto {
  /** Checked as a base58 public key by the service. Not required to be the caller's. */
  @IsString({ message: 'Enter a Solana address.' })
  wallet!: string;

  @IsOptional()
  @IsString()
  timeZone?: string;

  @IsOptional()
  @IsIn(['stocks', 'crypto'], { message: 'kind must be stocks or crypto' })
  kind?: WrappedKind;
}

class UpdateWrappedDto {
  @IsOptional()
  @IsIn(['stocks', 'crypto'], { message: 'kind must be stocks or crypto' })
  kind?: WrappedKind;

  @IsOptional()
  @IsBoolean({ message: 'shareAmounts must be true or false' })
  shareAmounts?: boolean;
}

@Controller('wrapped')
export class WrappedController {
  constructor(private readonly wrapped: WrappedService) {}

  /** Starts reading the wallet's year on-chain, or returns the card it already has. */
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  create(
    @CurrentSession() session: AuthSession,
    @Body() body: CreateWrappedDto,
  ) {
    return this.wrapped.create(session, body);
  }

  /** Build progress and the owner's view, polled while the card is made. */
  @Get('me')
  @Header('Cache-Control', 'no-store')
  mine(
    @CurrentSession() session: AuthSession,
    @Query('wallet', WalletAddressPipe) wallet: string,
    @Query('timeZone') timeZone?: string,
  ) {
    return this.wrapped.mine(session, wallet, timeZone);
  }

  /**
   * Owner only: the full view of one kind (`?kind=stocks|crypto`, default the chosen one),
   * dollar figures, PnL and plays included, as `{ stats, private }`.
   */
  @Get(':id/private')
  @Header('Cache-Control', 'no-store')
  privateView(
    @CurrentSession() session: AuthSession,
    @Param('id') id: string,
    @Query('kind') kind?: string,
  ) {
    return this.wrapped.privateView(session, id, kind);
  }

  /**
   * Public: Wrapped for a pasted Solana address, with no wallet connection.
   * On-chain stats only. Declared before `:id` on purpose.
   * The client address comes from Express `request.ip` (trusted proxy hops), not a raw header.
   */
  @Public()
  @Post('address')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  lookup(@Req() request: Request, @Body() body: LookupWrappedDto) {
    return this.wrapped.lookup(clientIp(request), body);
  }

  /** Same lookup, for progress polling. Repeating an address does not take another slot. */
  @Public()
  @Get('address')
  @Header('Cache-Control', 'no-store')
  lookupStatus(
    @Req() request: Request,
    @Query('wallet') wallet?: string,
    @Query('timeZone') timeZone?: string,
    @Query('kind') kind?: string,
  ) {
    return this.wrapped.lookup(clientIp(request), { wallet, timeZone, kind });
  }

  // Public: the cards featured on the Wrapped page. Declared before `:id` on purpose.
  @Public()
  @Get('featured')
  @Header('Cache-Control', 'public, max-age=60')
  featured(@Query('year') year?: string) {
    return this.wrapped.featured(year);
  }

  // Public: the share page and its image; only what the owner chose to share.
  @Public()
  @Get(':id')
  // Short, with no stale copies: turning off shared amounts or deleting must take hold fast.
  @Header('Cache-Control', 'public, max-age=15')
  get(@Param('id') id: string) {
    return this.wrapped.get(id);
  }

  /** The owner's choices: `{ kind?: 'stocks' | 'crypto', shareAmounts?: boolean }`. */
  @Patch(':id')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  update(
    @CurrentSession() session: AuthSession,
    @Param('id') id: string,
    @Body() body: UpdateWrappedDto,
  ) {
    return this.wrapped.update(session, id, body);
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  remove(@CurrentSession() session: AuthSession, @Param('id') id: string) {
    return this.wrapped.remove(session, id);
  }
}
