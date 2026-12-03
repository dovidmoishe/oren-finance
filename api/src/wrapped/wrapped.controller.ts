import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import { WrappedService } from './wrapped.service';

@Controller('wrapped')
export class WrappedController {
  constructor(private readonly wrapped: WrappedService) {}

  /** Starts reading the wallet's year on-chain, or returns the card it already has. */
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  create(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    return this.wrapped.create(authorization, body);
  }

  /** Build progress and the owner's view, polled while the card is made. */
  @Get('me')
  @Header('Cache-Control', 'no-store')
  mine(
    @Query('wallet', WalletAddressPipe) wallet: string,
    @Query('timeZone') timeZone?: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.wrapped.mine(authorization, wallet, timeZone);
  }

  /**
   * Owner only: the full view of one kind (`?kind=stocks|crypto`, default the chosen one),
   * dollar figures, PnL and plays included, as `{ stats, private }`.
   */
  @Get(':id/private')
  @Header('Cache-Control', 'no-store')
  privateView(
    @Param('id') id: string,
    @Query('kind') kind?: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.wrapped.privateView(authorization, id, kind);
  }

  /** Public: the cards featured on the Wrapped page. Declared before `:id` on purpose. */
  @Get('featured')
  @Header('Cache-Control', 'public, max-age=60')
  featured(@Query('year') year?: string) {
    return this.wrapped.featured(year);
  }

  /** Public, for the share page and its image. */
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
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    return this.wrapped.update(authorization, id, body);
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  remove(
    @Param('id') id: string,
    @Headers('authorization') authorization?: string,
  ) {
    return this.wrapped.remove(authorization, id);
  }
}
