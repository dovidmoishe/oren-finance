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
} from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import type { WrappedKind } from '../../types/wrapped';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { Public } from '../auth/public.decorator';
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
