import {
  Body,
  Controller,
  Header,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import type {
  CreateXCardBasketRequest,
  CreateXCardBasketResponse,
} from '../../types/x-card';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { MIN_BASKET_LEG_USD } from '../config/constants';
import { XCardBasketService } from './x-card-basket.service';

/** Largest basket one request can propose; each leg is still reviewed and signed. */
export const MAX_X_CARD_BASKET_USD = 1_000_000;

class CreateXCardBasketDto implements CreateXCardBasketRequest {
  @IsNumber(
    { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 },
    { message: 'Enter an amount in dollars and cents.' },
  )
  @Min(MIN_BASKET_LEG_USD, {
    message: `Enter at least $${MIN_BASKET_LEG_USD}.`,
  })
  @Max(MAX_X_CARD_BASKET_USD, {
    message: `Enter at most $${MAX_X_CARD_BASKET_USD.toLocaleString('en-US')}.`,
  })
  amountUsd!: number;

  /** Checked against the card's stocks by the service. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  assetIds?: string[];
}

/**
 * Baskets from X cards. Signed in (the global session guard applies): the owner and
 * visitors of a shared card can both build one. It only proposes; nothing is signed.
 */
@Controller('x-card')
export class XCardBasketController {
  constructor(private readonly baskets: XCardBasketService) {}

  @Post(':id/basket')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  create(
    @CurrentSession() session: AuthSession,
    @Param('id') id: string,
    @Body() body: CreateXCardBasketDto,
  ): Promise<CreateXCardBasketResponse> {
    return this.baskets.create(session, id, body);
  }
}
