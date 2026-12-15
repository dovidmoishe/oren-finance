import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { optionalModel } from './optional-commentary';
import type {
  Params,
  PriceMode,
  StrategyTestView,
} from '../../types/strategies';
import {
  AGENT_MODELS,
  type AgentModels,
} from '../agent-loop/agent-loop.module';
import { defaultLimits } from './limits';
import type { StrategySandbox } from './sandbox';
import { runStrategyTest, TEST_ROUND_TRIP_BPS } from './strategy-test';
import {
  pinnedRefs,
  StrategyTestData,
  TestDataError,
} from './strategy-test-data';
import {
  InvalidTestWindowError,
  testWindow,
  type TestPeriod,
} from './test-window';
import {
  DEFAULT_SUMMARY_MODEL,
  summarizeTest,
  testFacts,
} from './strategy-test-summary';
import {
  StrategyTestStore,
  TestDailyLimitError,
  TestInProgressError,
  testView,
  type TestRow,
} from './strategy-tests.store';
import {
  STRATEGY_SANDBOX,
  StrategyVersionStore,
} from './strategy-versions.store';

/** Tests a user may start in any 24 hours. */
export const TESTS_PER_DAY = 10;
/** After this interval a lost worker gets one recovery attempt. */
export const STALE_AFTER_MS = 10 * 60_000;
export const DEFAULT_STARTING_USD = 10_000;

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface StartTestInput {
  startingUsd?: number;
  params?: Params;
  assets?: string[];
  /** A preset window; ignored when `from` and `to` are given. Default 2w. */
  period?: TestPeriod;
  /** A custom window, YYYY-MM-DD, both inclusive. */
  from?: string;
  to?: string;
  /** Gateway model id for the summary; defaults to a small, cheap one. */
  model?: string;
  /** Price the replay as an agent in this mode would be; see `StrategyTestData`. */
  priceMode?: PriceMode;
}

/**
 * Starts strategy tests and runs them in the background: load CoinGecko
 * closes, replay the version over the chosen window, then summarise. The
 * client polls the row; a lost worker gets one deterministic replay.
 */
@Injectable()
export class StrategyTestService {
  private readonly log = new Logger(StrategyTestService.name);

  constructor(
    private readonly store: StrategyTestStore,
    private readonly versions: StrategyVersionStore,
    private readonly data: StrategyTestData,
    @Inject(STRATEGY_SANDBOX) private readonly sandbox: StrategySandbox,
    @Optional()
    @Inject(AGENT_MODELS)
    private readonly models: AgentModels = null,
  ) {}

  async start(
    ownerId: string,
    versionId: string,
    input: StartTestInput,
    now = new Date(),
  ): Promise<{ test: StrategyTestView; done: Promise<void> }> {
    await this.store.failStale(new Date(+now - STALE_AFTER_MS));
    if (
      (await this.store.countSince(ownerId, new Date(+now - DAY))) >=
      TESTS_PER_DAY
    )
      throw new HttpException(
        `You can start ${TESTS_PER_DAY} tests a day. Try again tomorrow.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    // Owner and visibility are checked here, as on the version page.
    const view = await this.versions.versionView(versionId, ownerId);
    const version = await this.versions.getVersionFor(versionId, ownerId);
    const assets = [
      ...new Set(
        (input.assets?.length
          ? input.assets
          : view.card.assets.length
            ? view.card.assets
            : view.defaultAssets
        ).map((a) => a.toUpperCase()),
      ),
    ];
    if (!assets.length)
      throw new BadRequestException('Pick at least one asset to test');
    const params = this.versions.resolveParams(
      version,
      input.params ?? {},
      assets,
    );
    const sessions = (() => {
      try {
        return testWindow(+now, input);
      } catch (e) {
        if (e instanceof InvalidTestWindowError)
          throw new BadRequestException(e.message);
        throw e;
      }
    })();
    // Pinned before the row exists, so the replay and any recovery read the
    // same coins, and a stock with no price in this mode is refused up front.
    const pinned = await this.data
      .pin(assets, input.priceMode, now)
      .catch((e: unknown) => {
        if (e instanceof TestDataError)
          throw new BadRequestException(e.message);
        throw e;
      });
    // The early count is a cheap refusal; this claim is the one that holds
    // under concurrent starts.
    const row = await this.store
      .create(
        {
          sources: pinned.sources,
          ownerId,
          versionId,
          assets,
          params,
          startingUsd: input.startingUsd ?? DEFAULT_STARTING_USD,
          windowStart: iso(sessions[0]),
          windowEnd: iso(sessions[sessions.length - 1]),
        },
        { since: new Date(+now - DAY), perDay: TESTS_PER_DAY },
      )
      .catch((e: unknown) => {
        if (e instanceof TestDailyLimitError)
          throw new HttpException(e.message, HttpStatus.TOO_MANY_REQUESTS);
        if (e instanceof TestInProgressError)
          throw new ConflictException(e.message);
        throw e;
      });
    const done = this.execute(row, {
      source: version.source,
      name: view.card.name,
      summary: view.card.summary,
      sessions,
      model: input.model,
      now,
    }).catch((e: unknown) => this.recordFailure(row, e));
    return { test: testView(row), done };
  }

  /** Recheck access and replay the exact saved window without repeating any AI charge. */
  async recover(now = new Date()) {
    const before = new Date(+now - STALE_AFTER_MS);
    await this.store.failStale(before);
    const row = await this.store.claimRecovery(before);
    if (!row) return;
    try {
      const version = await this.versions.getVersionFor(
        row.versionId,
        row.ownerId,
      );
      const card = await this.versions.card(row.versionId, row.ownerId);
      const sessions = testWindow(+now, {
        from: row.windowStart,
        to: row.windowEnd,
      });
      await this.execute(row, {
        source: version.source,
        name: card.name,
        summary: card.summary,
        sessions,
        now,
      });
    } catch (e) {
      await this.recordFailure(row, e);
    }
  }

  private async recordFailure(row: TestRow, e: unknown) {
    this.log.error({
      msg: 'Strategy test failed',
      testId: row.id,
      error: e instanceof Error ? e.name : 'NonError',
    });
    await this.store
      .fail(
        row.id,
        e instanceof TestDataError
          ? e.message
          : 'The test could not finish. Try again later.',
        !!row.recoveredAt,
      )
      .catch((failed: unknown) =>
        this.log.error({
          msg: 'Strategy test failure could not be recorded',
          testId: row.id,
          error: failed instanceof Error ? failed.name : 'NonError',
        }),
      );
  }

  private async execute(
    row: TestRow,
    v: {
      source: string;
      name: string;
      summary: string;
      sessions: number[];
      model?: string;
      now: Date;
    },
  ) {
    const data = await this.data.load(
      row.assets,
      v.sessions,
      v.now,
      pinnedRefs(row.assets, row.sources),
    );
    const result = runStrategyTest({
      strategy: this.sandbox.load(v.source),
      params: row.params,
      assets: row.assets,
      series: data.series,
      index: data.index,
      sessions: v.sessions,
      startingUsd: row.startingUsd,
      limits: defaultLimits(row.assets, row.startingUsd),
      roundTripBps: Object.fromEntries(
        row.assets.map((a) => [a, TEST_ROUND_TRIP_BPS]),
      ),
      sources: data.sources,
      indexSource: data.indexSource,
      warnings: data.warnings,
    });
    const facts = testFacts(result, { name: v.name, summary: v.summary });
    const model = row.recoveredAt
      ? null
      : await optionalModel(
          () => this.models?.(v.model ?? DEFAULT_SUMMARY_MODEL) ?? null,
        );
    const summary = await summarizeTest(facts, model);
    if (summary.fallback && model)
      this.log.warn({
        msg: 'Strategy test summary used the template',
        testId: row.id,
      });
    await this.store.finish(row.id, {
      result,
      sources: data.sources,
      summary: summary.text,
      summaryModel: summary.model,
      recovery: !!row.recoveredAt,
    });
  }

  async get(id: string, ownerId: string) {
    await this.store.failStale(new Date(Date.now() - STALE_AFTER_MS));
    return testView(await this.store.get(id, ownerId));
  }

  async list(ownerId: string, versionId?: string) {
    await this.store.failStale(new Date(Date.now() - STALE_AFTER_MS));
    return (await this.store.list(ownerId, versionId)).map((r) =>
      testView(r, false),
    );
  }
}
