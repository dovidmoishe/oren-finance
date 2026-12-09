import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUserId } from '../auth/current-session.decorator';
import { SessionOnly } from '../auth/public.decorator';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { strategiesEnabledFor } from './enabled';
import {
  ListStrategyTestsQuery,
  StartStrategyTestDto,
} from './strategy-tests.dto';
import { StrategyTestService } from './strategy-tests.service';

/**
 * Two-week tests on paper money for the signed-in user: start one on a
 * version, then poll it. Paper only: a test never signs or moves money.
 */
@Controller('me')
@SessionOnly()
export class StrategyTestsController {
  constructor(
    private readonly tests: StrategyTestService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** A 404 unless strategies are on for this user. */
  private enabled(owner: string) {
    if (!strategiesEnabledFor(this.env, owner)) throw new NotFoundException();
  }

  @Post('strategies/versions/:id/tests')
  @Header('Cache-Control', 'private, no-store')
  async start(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: StartStrategyTestDto,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    const { test } = await this.tests.start(owner, id, body);
    return test;
  }

  @Get('strategy-tests/:id')
  @Header('Cache-Control', 'private, no-store')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return this.tests.get(id, owner);
  }

  @Get('strategy-tests')
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Query() query: ListStrategyTestsQuery,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return { tests: await this.tests.list(owner, query.versionId) };
  }
}
