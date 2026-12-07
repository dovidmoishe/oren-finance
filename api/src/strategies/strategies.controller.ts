import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  describeLimits,
  defaultLimits,
  LIMIT_LABELS,
  MAX_COST_BUDGET_PCT,
} from './limits';
import { TokensStrategyMarket } from './market';
import { strategiesEnabled } from './enabled';
import { StrategyStore } from './strategy.store';

const ticker = z.string().regex(/^[A-Za-z][A-Za-z0-9.]{0,9}$/);

const startBody = z
  .object({
    versionId: z.uuid(),
    assets: z.array(ticker).min(1).max(20),
    params: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
    limits: z.unknown().optional(),
  })
  .strict();

const paramsBody = z
  .object({ params: z.record(z.string(), z.union([z.number(), z.string()])) })
  .strict();

const limitsBody = z.object({ limits: z.unknown() }).strict();

/**
 * Strategies and their paper runs for the signed-in user. Behind
 * STRATEGY_PAPER_ENABLED, like the worker that steps the runs.
 */
@Controller('me')
export class StrategiesController {
  constructor(
    private readonly auth: PrivyWalletAuth,
    private readonly store: StrategyStore,
    private readonly market: TokensStrategyMarket,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private async owner(token?: string) {
    if (!strategiesEnabled(this.env)) throw new NotFoundException();
    return (await this.auth.requireAccountIdentity(token)).userId;
  }

  @Get('strategies')
  @Header('Cache-Control', 'private, no-store')
  async strategies(@Headers('authorization') token?: string) {
    const owner = await this.owner(token);
    return {
      strategies: await this.store.listStrategies(owner),
      limitLabels: LIMIT_LABELS,
      maxCostBudgetPct: MAX_COST_BUDGET_PCT,
    };
  }

  @Get('strategies/versions/:id')
  @Header('Cache-Control', 'private, no-store')
  async version(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('authorization') token?: string,
  ) {
    const owner = await this.owner(token);
    const view = await this.store.versionView(id, owner);
    return {
      ...view,
      defaultLimits: defaultLimits(
        view.defaultAssets.length ? view.defaultAssets : ['QQQ'],
      ),
    };
  }

  @Get('strategy-runs')
  @Header('Cache-Control', 'private, no-store')
  async runs(@Headers('authorization') token?: string) {
    return { runs: await this.store.listRuns(await this.owner(token)) };
  }

  @Post('strategy-runs')
  @Header('Cache-Control', 'private, no-store')
  async start(@Body() body: unknown, @Headers('authorization') token?: string) {
    const owner = await this.owner(token);
    const parsed = startBody.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Expected versionId, assets, and optional params and limits',
      );
    const assets = [...new Set(parsed.data.assets.map((a) => a.toUpperCase()))];
    const refs = await this.market.resolve(assets);
    const run = await this.store.startRun({
      ownerId: owner,
      versionId: parsed.data.versionId,
      mode: 'paper',
      assets,
      params: parsed.data.params,
      limits: parsed.data.limits,
      refs,
    });
    return { id: run.id };
  }

  @Get('strategy-runs/:id')
  @Header('Cache-Control', 'private, no-store')
  async run(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('authorization') token?: string,
  ) {
    const owner = await this.owner(token);
    const run = await this.store.getRun(id, owner);
    const [events, decision, card, version] = await Promise.all([
      this.store.events(id, owner, 200),
      this.store.lastDecision(id),
      this.store.card(run.versionId, owner),
      this.store.getVersion(run.versionId),
    ]);
    return {
      id: run.id,
      status: run.status,
      holdReasons: run.holdReasons,
      assets: run.assets,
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
      },
      events: events.map((e) => ({
        id: e.id,
        at: e.at,
        type: e.type,
        explanation: e.explanation,
      })),
    };
  }

  @Put('strategy-runs/:id/params')
  async params(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('authorization') token?: string,
  ) {
    const owner = await this.owner(token);
    const parsed = paramsBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Expected params');
    await this.store.setParams(id, owner, parsed.data.params);
    return { ok: true };
  }

  @Put('strategy-runs/:id/limits')
  async limits(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('authorization') token?: string,
  ) {
    const owner = await this.owner(token);
    const parsed = limitsBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Expected limits');
    await this.store.setLimits(id, owner, parsed.data.limits);
    return { ok: true };
  }

  @Post('strategy-runs/:id/pause')
  async pause(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('authorization') token?: string,
  ) {
    const owner = await this.owner(token);
    await this.store.hold(id, 'user', 'paused by you', owner);
    return { ok: true };
  }

  @Post('strategy-runs/:id/resume')
  async resume(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('authorization') token?: string,
  ) {
    const owner = await this.owner(token);
    await this.store.lift(id, 'user', 'user', owner);
    return { ok: true };
  }

  @Post('strategy-runs/:id/end')
  async end(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('authorization') token?: string,
  ) {
    const owner = await this.owner(token);
    await this.store.endRun(id, owner);
    return { ok: true };
  }
}
