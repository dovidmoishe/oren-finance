import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  X_CARD_ACTIONS,
  type CreateInterestsCardRequest,
  type CreateXCardRequest,
  type XCardAction,
  type XCardInterest,
} from '../../types/x-card';
import type { ClientIdentity } from '../abuse/client-identity';
import { RequestClient } from '../abuse/request-client.decorator';
import { OptionalUserId } from '../auth/current-session.decorator';
import { OptionalSession, Public } from '../auth/public.decorator';
import { XCardService } from './x-card.service';

class CreateXCardDto implements CreateXCardRequest {
  /** Normalised and checked by the service (a 400 names what is accepted). */
  @IsString({ message: 'Enter an X username.' })
  @MaxLength(200, { message: 'Enter an X username.' })
  username!: string;

  /** The card whose link brought this visitor here. The service ignores ids that aren't cards. */
  @IsOptional()
  @IsString()
  ref?: string;
}

class CreateInterestsCardDto
  extends CreateXCardDto
  implements CreateInterestsCardRequest
{
  /** Checked as three distinct known interests by the service. */
  @IsArray({ message: 'Pick three interests.' })
  @IsString({ each: true, message: 'Pick three interests.' })
  interests!: XCardInterest[];
}

class RecordXCardActionDto {
  @IsIn(X_CARD_ACTIONS, { message: 'Unknown card action' })
  action!: XCardAction;
}

@Controller('x-card')
export class XCardController {
  constructor(private readonly cards: XCardService) {}

  // Public: anyone can make the card of any public X account by typing its username;
  // no sign-in. Abuse of the paid X read is held back by the client limiter (charged
  // only before a paid read), the per-IP `x-card-create` rule in common/rate-limit.ts
  // and the daily X spend cap. A valid session, if sent, only records who made it.
  @Public()
  @OptionalSession()
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  create(
    @Body() body: CreateXCardDto,
    @RequestClient() client: ClientIdentity,
    @OptionalUserId() userId: string | undefined,
  ) {
    return this.cards.create({ userId, client }, body.username, body.ref);
  }

  // Public: the free card from three picked interests under a typed username. It
  // reads nothing from X; each card is charged to the client limiter and the per-IP
  // `x-card-create` rule applies. A valid session, if sent, only records who made it.
  @Public()
  @OptionalSession()
  @Post('interests')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  createFromInterests(
    @Body() body: CreateInterestsCardDto,
    @RequestClient() client: ClientIdentity,
    @OptionalUserId() userId: string | undefined,
  ) {
    return this.cards.createFromInterests(
      { userId, client },
      body.username,
      body.interests,
    );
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

  // Public: the share page and its image read the card. It holds only public X
  // details (name, handle, picture) and the picks. A replaced posts card's id answers
  // with the account's current card (a different `id`).
  @Public()
  @Get(':id')
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=60')
  get(@Param('id') id: string) {
    return this.cards.get(id);
  }
}
