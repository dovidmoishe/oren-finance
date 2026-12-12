import { Controller, Get, Header, Inject, Param } from '@nestjs/common';
import { CurrentUserId } from '../auth/current-session.decorator';
import { SessionOnly } from '../auth/public.decorator';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { HoldersService } from './holders.service';

@Controller('me/stocks')
@SessionOnly()
export class HoldersController {
  constructor(
    private readonly holders: HoldersService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}
  @Get(':assetId/holders')
  @Header('Cache-Control', 'private, no-store')
  card(@CurrentUserId() owner: string, @Param('assetId') assetId: string) {
    if (!this.env.STRATEGY_USERS.includes(owner) || !this.holders.configured)
      return { enabled: false };
    return this.holders.card(assetId);
  }
}
