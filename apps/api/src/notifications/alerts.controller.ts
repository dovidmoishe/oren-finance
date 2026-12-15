import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { IsIn, IsString, Matches } from 'class-validator';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { PriceAlerts, type NewAlert } from './alerts';

const INVALID_ALERT =
  'Supply an asset, variant, direction, and positive USD price';

/** Exactly the four fields the app sends; `parseAlert` rechecks the price is positive. */
class CreatePriceAlertDto implements NewAlert {
  @IsString({ message: INVALID_ALERT })
  @Matches(/^[\w.-]{1,120}$/, { message: INVALID_ALERT })
  assetId!: string;

  @IsString({ message: INVALID_ALERT })
  @Matches(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, { message: INVALID_ALERT })
  mint!: string;

  @IsIn(['above', 'below'], { message: INVALID_ALERT })
  direction!: 'above' | 'below';

  @IsString({ message: INVALID_ALERT })
  @Matches(/^\d{1,12}(?:\.\d{1,8})?$/, { message: INVALID_ALERT })
  target!: string;
}

@Controller('me/price-alerts')
export class PriceAlertsController {
  constructor(private readonly alerts: PriceAlerts) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentSession() session: AuthSession,
    @Query('assetId') assetId?: string,
  ) {
    if (
      assetId !== undefined &&
      (typeof assetId !== 'string' || !/^[\w.-]{1,120}$/.test(assetId))
    ) {
      throw new BadRequestException('Invalid asset');
    }
    return this.alerts.list(session.userId, session.emailVerified, assetId);
  }

  @Post()
  create(
    @CurrentSession() session: AuthSession,
    @Body() body: CreatePriceAlertDto,
  ) {
    return this.alerts.create(session.userId, session.emailVerified, body);
  }

  @Delete(':id')
  async cancel(
    @CurrentSession() session: AuthSession,
    @Param('id') id: string,
  ) {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
      throw new BadRequestException('Invalid alert');
    await this.alerts.cancel(session.userId, id);
    return { canceled: true };
  }
}
