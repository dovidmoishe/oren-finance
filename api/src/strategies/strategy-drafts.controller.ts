import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUserId } from '../auth/current-session.decorator';
import { SessionOnly } from '../auth/public.decorator';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategiesEnabledFor } from './enabled';
import { StrategyDraftService } from './strategy-drafts.service';

/**
 * Strategy drafts from chat for the signed-in user: the card polls one while
 * Oren writes it. Drafts are created by the chat tools, not over HTTP. Behind
 * STRATEGY_PAPER_ENABLED, like the rest of the strategy routes.
 */
@Controller('me/strategy-drafts')
@SessionOnly()
export class StrategyDraftsController {
  constructor(
    private readonly drafts: StrategyDraftService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** A 404 unless strategies are on for this user. */
  private enabled(owner: string) {
    if (!strategiesEnabledFor(this.env, owner)) throw new NotFoundException();
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentUserId() owner: string) {
    this.enabled(owner);
    return { drafts: await this.drafts.list(owner) };
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return this.drafts.get(id, owner);
  }

  /** Hides the draft's card; the strategy stays unstarted. */
  @Post(':id/discard')
  async discard(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return this.drafts.discard(id, owner);
  }
}
