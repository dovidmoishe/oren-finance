import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { IsArray, IsIn, IsOptional, IsString } from 'class-validator';
import { X_CARD_ACTIONS, type XCardAction } from '../../types/x-card';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { Public } from '../auth/public.decorator';
import { XCardService } from './x-card.service';

class CreateXCardDto {
  /** The card whose link brought this person here. The service ignores ids that aren't cards. */
  @IsOptional()
  @IsString()
  ref?: string;
}

class CreateInterestsCardDto extends CreateXCardDto {
  /** Checked as three distinct known interests by the service. */
  @IsArray({ message: 'Pick three interests.' })
  @IsString({ each: true, message: 'Pick three interests.' })
  interests!: string[];
}

class RecordXCardActionDto {
  @IsIn(X_CARD_ACTIONS, { message: 'Unknown card action' })
  action!: XCardAction;
}

@Controller('x-card')
export class XCardController {
  constructor(private readonly cards: XCardService) {}

  @Get('me')
  @Header('Cache-Control', 'no-store')
  mine(@CurrentSession() session: AuthSession) {
    return this.cards.mine(session);
  }

  /** Reads the linked X account's recent posts once and makes the card. */
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  create(@CurrentSession() session: AuthSession, @Body() body: CreateXCardDto) {
    return this.cards.create(session, body.ref);
  }

  /** The free card from three picked interests, when X can't be read. */
  @Post('interests')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  createFromInterests(
    @CurrentSession() session: AuthSession,
    @Body() body: CreateInterestsCardDto,
  ) {
    return this.cards.createFromInterests(session, body.interests, body.ref);
  }

  // Public: share buttons on the public card page count clicks for anyone. It only
  // increments a counter on an existing card and reads nothing back. Throttled per IP
  // by the `x-card-action` rule in common/rate-limit.ts.
  @Public()
  @Post(':id/action')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  recordAction(@Param('id') id: string, @Body() body: RecordXCardActionDto) {
    return this.cards.recordAction(id, body.action);
  }

  // Public: the share page and its image read the card. It holds only what the owner
  // chose to put on it (X name, handle, picture and picks). A replaced card's id answers
  // with the account's current card (a different `id`); a deleted card is gone.
  @Public()
  @Get(':id')
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=60')
  get(@Param('id') id: string) {
    return this.cards.get(id);
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  remove(@CurrentSession() session: AuthSession, @Param('id') id: string) {
    return this.cards.remove(session, id);
  }
}
