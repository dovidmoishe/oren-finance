import { compareSources } from './test-records';
import { StrategyTestStore } from './strategy-tests.store';
import { StrategyRunJobStore } from './run-jobs.store';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUserId } from '../auth/current-session.decorator';
import { SessionOnly } from '../auth/public.decorator';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { testPeriodOptions } from './test-window';
import {
  describeLimits,
  defaultLimits,
  LIMIT_LABELS,
  MAX_COST_BUDGET_PCT,
} from './limits';
import { priceModeOf, runPriceSources } from './price-modes';
import { PriceSourceError, StrategyPriceSources } from './price-sources';
import { strategiesEnabledFor } from './enabled';
import {
  RenameStrategyRunDto,
  SetStrategyLimitsDto,
  SetStrategyParamsDto,
  StartStrategyRunDto,
} from './strategies.dto';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import { StrategyVersionStore } from './strategy-versions.store';

/**
 * Strategies and their paper runs for the signed-in user. Behind
 * STRATEGY_PAPER_ENABLED, like the worker that steps the runs.
 */
@Controller('me')
@SessionOnly()
export class StrategiesController {
  constructor(
    private readonly store: StrategyRunStore,
    private readonly steps: StrategyStepStore,
    private readonly jobs: StrategyRunJobStore,
    private readonly versions: StrategyVersionStore,
    private readonly prices: StrategyPriceSources,
    private readonly tests: StrategyTestStore,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** A 404 unless strategies are on for this user. */
  private enabled(owner: string) {
    if (!strategiesEnabledFor(this.env, owner)) throw new NotFoundException();
  }

  /** Whether this user sees strategies; the web app hides them otherwise. */
  @Get('strategy-access')
  @Header('Cache-Control', 'private, no-store')
  access(@CurrentUserId() owner: string) {
    return { enabled: strategiesEnabledFor(this.env, owner) };
  }

  @Get('strategies')
  @Header('Cache-Control', 'private, no-store')
  async strategies(@CurrentUserId() owner: string) {
    this.enabled(owner);
    return {
      strategies: await this.versions.listStrategies(owner),
      limitLabels: LIMIT_LABELS,
      maxCostBudgetPct: MAX_COST_BUDGET_PCT,
      testPeriods: testPeriodOptions(),
    };
  }

  @Get('strategies/versions/:id')
  @Header('Cache-Control', 'private, no-store')
  async version(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    const view = await this.versions.versionView(id, owner);
    return {
      ...view,
      defaultLimits: defaultLimits(
        view.defaultAssets.length ? view.defaultAssets : ['QQQ'],
      ),
    };
  }

  @Get('strategy-runs')
  @Header('Cache-Control', 'private, no-store')
  async runs(@CurrentUserId() owner: string) {
    this.enabled(owner);
    return { runs: await this.store.listRuns(owner) };
  }

  @Post('strategy-runs')
  @Header('Cache-Control', 'private, no-store')
  async start(
    @Body() body: StartStrategyRunDto,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    const assets = [...new Set(body.assets.map((a) => a.toUpperCase()))];
    // Refuse foreign versions and full slots before spending provider calls.
    await this.store.assertCanStart(owner, body.versionId, 'paper');
    const refs = await this.prices
      .forRun(assets, body.priceMode ?? 'stock', new Date())
      .catch((e: unknown) => {
        if (e instanceof PriceSourceError)
          throw new BadRequestException(e.message);
        throw e;
      });
    if (body.sourceTestId) {
      const test = await this.tests.get(body.sourceTestId, owner);
      if (
        test.versionId !== body.versionId ||
        test.status !== 'done' ||
        !test.result ||
        !compareSources(test.result.sources, assets, refs)
      ) {
        throw new BadRequestException(
          'The prices no longer match this test. Try the playbook on history again before starting.',
        );
      }
    }
    const run = await this.store.startRun({
      ownerId: owner,
      versionId: body.versionId,
      mode: 'paper',
      assets,
      params: body.params,
      limits: body.limits,
      refs,
      name: body.name,
    });
    return { id: run.id };
  }

  @Get('strategy-runs/:id/schedule')
  @Header('Cache-Control', 'private, no-store')
  async schedule(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    return { schedule: await this.jobs.schedule(id, owner) };
  }

  @Get('strategy-runs/:id')
  @Header('Cache-Control', 'private, no-store')
  async run(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    const run = await this.store.getRun(id, owner);
    const [events, decision, card, version] = await Promise.all([
      this.store.events(id, owner, 200),
      this.steps.lastDecision(id),
      this.versions.card(run.versionId, owner),
      this.versions.getVersionFor(run.versionId, run.ownerId),
    ]);
    return {
      id: run.id,
      name: run.name ?? card.name,
      strategyName: card.name,
      versionId: run.versionId,
      status: run.status,
      holdReasons: run.holdReasons,
      assets: run.assets,
      priceMode: priceModeOf(run.refs),
      priceSources: runPriceSources(run.assets, run.refs),
      params: run.params,
      paramsSchema: version.paramsSchema,
      limits: run.limits,
      limitLines: describeLimits(run.limits),
      book: run.book,
      nextAt: run.nextAt,
      lastDecisionAt: run.lastDecisionAt,
      endedAt: run.endedAt,
      createdAt: run.createdAt,
      card,
      decision: decision && {
        at: decision.at,
        targets: decision.targets,
        checks: decision.checks,
        // Inputs are kept for the latest decision only, on the book.
        inputs:
          run.book?.lastDecisionInputs?.at === decision.at.toISOString()
            ? run.book.lastDecisionInputs
            : null,
      },
      events: events.map((e) => ({
        id: e.id,
        at: e.at,
        type: e.type,
        explanation: e.explanation,
        ...(e.type === 'decision' && e.payload?.inputs
          ? { inputs: e.payload.inputs }
          : {}),
      })),
    };
  }

  @Put('strategy-runs/:id/params')
  async params(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetStrategyParamsDto,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    await this.store.setParams(id, owner, body.params);
    return { ok: true };
  }

  @Put('strategy-runs/:id/limits')
  async limits(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetStrategyLimitsDto,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    await this.store.setLimits(id, owner, body.limits);
    return { ok: true };
  }

  @Put('strategy-runs/:id/name')
  async rename(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RenameStrategyRunDto,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    const run = await this.store.rename(id, owner, body.name);
    return { name: run.name };
  }

  @Post('strategy-runs/:id/pause')
  async pause(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    await this.store.hold(id, 'user', 'paused by you', owner);
    return { ok: true };
  }

  @Post('strategy-runs/:id/resume')
  async resume(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    await this.store.lift(id, 'user', 'user', owner);
    return { ok: true };
  }

  @Post('strategy-runs/:id/end')
  async end(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() owner: string,
  ) {
    this.enabled(owner);
    await this.store.endRun(id, owner);
    return { ok: true };
  }
}
