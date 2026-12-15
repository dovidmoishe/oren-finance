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
import { StrategyFindingsService } from './strategy-findings.service';

/** The Watcher's findings on the signed-in user's runs, behind the same switch as strategies. */
@Controller('me/strategy-runs/:runId/findings')
@SessionOnly()
export class StrategyFindingsController {
  constructor(
    private readonly findings: StrategyFindingsService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private enabled(owner: string) {
    if (!strategiesEnabledFor(this.env, owner)) throw new NotFoundException();
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Param('runId', ParseUUIDPipe) runId: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return { findings: await this.findings.list(runId, owner) };
  }

  @Post(':findingId/dismiss')
  @Header('Cache-Control', 'private, no-store')
  async dismiss(
    @Param('runId', ParseUUIDPipe) runId: string,
    @Param('findingId', ParseUUIDPipe) findingId: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return { finding: await this.findings.dismiss(runId, findingId, owner) };
  }

  @Post(':findingId/apply')
  @Header('Cache-Control', 'private, no-store')
  async apply(
    @Param('runId', ParseUUIDPipe) runId: string,
    @Param('findingId', ParseUUIDPipe) findingId: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return { finding: await this.findings.apply(runId, findingId, owner) };
  }
}
