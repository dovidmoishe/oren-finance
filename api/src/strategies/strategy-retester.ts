import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AgentModelService } from '../agent/models/agent-models.service';
import type { ChatModelSource } from '../agent/models/agent-models.service';
import { backtestBehaviour, driftFinding, retestBehaviour } from './drift';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyTestService } from './strategy-tests.service';
import { StrategyVersionStore } from './strategy-versions.store';
import {
  FindingTransitionError,
  StrategyWatchStore,
} from './strategy-watch.store';
import { watchDay } from './strategy-watcher';
import { writeWatchNote } from './watch-note';

/** Days between retests of one run, and the youngest run that gets one. */
export const RETEST_EVERY_DAYS = 30;

/** A retest's strategy test did not finish; the run is tried again on a later day. */
export class RetestFailedError extends Error {
  constructor(readonly testId: string) {
    super(`retest ${testId} did not finish`);
    this.name = 'RetestFailedError';
  }
}

/**
 * The Re-tester (docs/strategy-templates.md, section 10). Once a month per
 * running paper run, after a trading day's close, it tests the run's version
 * with the run's assets and settings on the last month of prices, through the
 * same engine as user tests (the test is saved and linked), and compares how
 * it behaved with its backtest. A large gap is a `drift` finding with the
 * agent's note; a later retest that matches again resolves it.
 */
@Injectable()
export class StrategyRetester {
  private readonly log = new Logger(StrategyRetester.name);

  constructor(
    private readonly store: StrategyWatchStore,
    private readonly runs: StrategyRunStore,
    private readonly versions: StrategyVersionStore,
    private readonly tests: StrategyTestService,
    /** The model each user picked in chat, as for the Watcher. */
    @Inject(AgentModelService)
    private readonly models: ChatModelSource | null,
  ) {}

  async tick(now = new Date()) {
    const day = watchDay(now);
    if (!day) return;
    for (const runId of await this.store.claimRetest(day, RETEST_EVERY_DAYS)) {
      try {
        await this.retest(runId, now);
        await this.store.finishRetest(runId, day);
      } catch (e) {
        // Class name only: provider messages can carry URLs and keys. A failed or
        // refused test is tried again the next day, never on the next tick.
        this.log.warn({
          msg: 'Strategy retest failed',
          runId,
          error: e instanceof Error ? e.name : 'error',
        });
        await this.store.deferRetest(runId, day);
      }
    }
  }

  /** One retest of one run. Exposed for tests. */
  async retest(runId: string, now = new Date()) {
    const run = await this.runs.getRun(runId);
    if (run.status === 'ended') return;
    const version = await this.versions.getVersionFor(
      run.versionId,
      run.ownerId,
    );
    const then = backtestBehaviour(version.gateReport);
    // No backtest to compare with (an old or ungated version): nothing to say.
    if (!then) return;

    const { test, done } = await this.tests.start(
      run.ownerId,
      run.versionId,
      {
        period: '1m',
        params: run.params,
        assets: run.assets,
        startingUsd: run.book?.startingUsd,
      },
      now,
    );
    await done;
    const finished = await this.tests.get(test.id, run.ownerId);
    if (finished.status !== 'done' || !finished.result)
      throw new RetestFailedError(test.id);
    const behaviour = retestBehaviour(finished.result);
    if (!behaviour) throw new RetestFailedError(test.id);

    const finding = driftFinding(behaviour, then, {
      testId: test.id,
      from: finished.result.window.from,
      to: finished.result.window.to,
      sessions: finished.result.window.sessions,
    });
    const live = (await this.store.live(runId)).find((r) => r.kind === 'drift');
    if (!finding) {
      if (live) await this.resolve(live.id);
      return;
    }
    // A dismissed drift finding stays quiet until a retest matches again.
    if (live?.status === 'dismissed') return;

    const card = await this.versions.card(run.versionId, run.ownerId);
    const model = this.models
      ? this.models.chatModel(await this.models.resolve(run.ownerId))
      : null;
    const note = await writeWatchNote(
      finding,
      {
        id: run.id,
        name: card.name,
        summary: card.summary,
        assets: run.assets,
        params: run.params,
        paramsSchema: version.paramsSchema,
        limits: run.limits,
      },
      [],
      model,
      {
        endUserId: createHash('sha256')
          .update(run.ownerId)
          .digest('hex')
          .slice(0, 32),
        traceId: `retest-${run.id}`,
      },
    );
    const written = { text: note.text, model: note.model };
    // Still drifting a month later: the new numbers, note, change and test link replace the old ones together.
    if (live)
      await this.store.renew(live.id, finding.facts, written, note.proposal);
    else await this.store.openFinding(runId, finding, written, note.proposal);
  }

  /** Resolves a drift finding that no longer holds; one the user applied or dismissed meanwhile is left as it is. */
  private async resolve(findingId: string) {
    try {
      await this.store.transition(findingId, 'resolved');
    } catch (e) {
      if (!(e instanceof FindingTransitionError)) throw e;
    }
  }
}
