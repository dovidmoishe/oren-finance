import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import type { StrategyDraftProgress } from '../../types/strategy-drafts';
import {
  AGENT_MODELS,
  type AgentModels,
} from '../agent-loop/agent-loop.module';
import { PostgresRunSink } from '../agent-loop/recorder';
import type { AgentEvent, AgentResult, StopReason } from '../agent-loop/types';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  authorAndSave,
  type AuthorDeps,
  type StrategyAgentOutput,
} from './author-agent';
import { authorAudit } from './author-audit';
import { strategyWorkersEnabled } from './enabled';
import { startGateThread, type GateThread } from './gate-thread';
import type { GateThreadInput } from './gate-thread.worker';
import {
  STRATEGY_SANDBOX,
  StrategyVersionStore,
} from './strategy-versions.store';
import { StrategyDraftStore, type DraftRow } from './strategy-drafts.store';
import type { StrategySandbox } from './sandbox';

/** Starts the gates for one draft; a worker thread outside tests. */
export const DRAFT_GATES = Symbol('DRAFT_GATES');
export type DraftGates = (input: GateThreadInput) => GateThread;

/** Drafts written at once in this process. Each holds a gate thread. */
const MAX_PARALLEL = 2;
/** A started draft whose heartbeat is older than this was orphaned by a restart. */
const STALE_HEARTBEAT_MS = 3 * 60_000;
/** A draft nobody started within this long fails instead of waiting forever. */
const MAX_QUEUED_MS = 30 * 60_000;

/** Why a draft failed, in one sentence the card can show. */
export function failureReason(stop: StopReason, error: string | null): string {
  switch (stop) {
    case 'budget':
      return 'It reached its $2 drafting budget before a version passed every gate.';
    case 'deadline':
      return 'It ran out of its 20 minutes before a version passed every gate.';
    case 'max_turns':
    case 'max_tool_calls':
    case 'stuck':
      return 'It ran out of drafts before one passed every gate.';
    case 'aborted':
      return 'Oren restarted while drafting this strategy.';
    case 'model_error':
      return 'The model that writes strategies did not answer.';
    default:
      return error
        ? 'Drafting stopped before a version passed every gate.'
        : 'Drafting ended without a strategy.';
  }
}

/** Turns the author's events into progress the card can poll. */
export class DraftProgress {
  private tested = new Set<string>();
  private turn = 0;
  runId: string | null = null;

  constructor(private readonly now: () => Date = () => new Date()) {}

  /** The progress after this event, or null when it changes nothing worth saving. */
  next(e: AgentEvent): StrategyDraftProgress | null {
    const at = this.now().toISOString();
    const make = (
      step: StrategyDraftProgress['step'],
      label: string,
    ): StrategyDraftProgress => ({
      step,
      draft: this.tested.size,
      turn: this.turn,
      label,
      updatedAt: at,
    });
    switch (e.type) {
      case 'start':
        this.runId = e.runId;
        this.turn = 1;
        return make('writing', 'writing the first draft');
      case 'turn':
        this.turn = e.record.turn + 1;
        return null;
      case 'tool_start': {
        const name = e.call.name;
        if (name === 'test_strategy' || name === 'submit_strategy') {
          const source = sourceOf(e.input);
          if (source) this.tested.add(hash(source));
        }
        if (name === 'test_strategy')
          return make(
            'testing',
            `draft ${this.tested.size} · running the gates`,
          );
        if (name === 'submit_strategy')
          return make(
            'saving',
            `draft ${this.tested.size} · saving the strategy`,
          );
        if (name === 'decline_thesis') return make('saving', 'wrapping up');
        return null;
      }
      case 'tool_end':
        if (e.call.name !== 'test_strategy') return null;
        return e.isError
          ? make('fixing', `draft ${this.tested.size} · fixing what failed`)
          : make('testing', `draft ${this.tested.size} · passed the gates`);
      default:
        return null;
    }
  }

  done(label: string): StrategyDraftProgress {
    return {
      step: 'done',
      draft: this.tested.size,
      turn: this.turn,
      label,
      updatedAt: this.now().toISOString(),
    };
  }
}

const hash = (s: string) => createHash('sha256').update(s.trim()).digest('hex');
function sourceOf(input: unknown): string | null {
  if (typeof input !== 'object' || input === null) return null;
  const source = (input as { source?: unknown }).source;
  return typeof source === 'string' ? source : null;
}

/**
 * Writes queued strategy drafts in the background with the author agent
 * (`authorAndSave`), recording every turn in `agent_runs`. One draft at a time
 * per user (the store refuses a second), at most two at once per process, and
 * each within the author's limits ($2, 20 minutes). A draft starts as soon as
 * it is created (`kick`); the tick picks up the rest and fails drafts a
 * restart left behind.
 */
@Injectable()
export class StrategyDraftWorker implements OnModuleInit, OnModuleDestroy {
  readonly job: ScheduledJob;
  private readonly logger = new Logger(StrategyDraftWorker.name);
  private readonly running = new Map<string, AbortController>();
  private readonly settled = new Set<Promise<void>>();

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly drafts: StrategyDraftStore,
    private readonly versions: StrategyVersionStore,
    @Inject(STRATEGY_SANDBOX) private readonly sandbox: StrategySandbox,
    @Inject(AGENT_MODELS) private readonly models: AgentModels,
    private readonly sink: PostgresRunSink,
    jobs: ScheduledJobs,
    @Optional() @Inject(DRAFT_GATES) private readonly gates?: DraftGates,
  ) {
    this.job = jobs.register({
      name: 'strategy-drafts',
      intervalMs: 30_000,
      firstRunAfterMs: 0,
      // Drafts are paper only and never sign or move money; the preview runs the paper lab.
      runInPreview: true,
      enabled: () => strategyWorkersEnabled(env) && models !== null,
      run: () => this.tick(),
    });
  }

  onModuleInit() {
    this.job.start();
  }

  async onModuleDestroy() {
    for (const c of this.running.values()) c.abort();
    await Promise.allSettled([...this.settled]);
  }

  /** Whether drafts created now will be written by this process. */
  available(): boolean {
    return this.job.enabled();
  }

  /** Starts queued drafts now instead of on the next tick. */
  kick(): void {
    void this.job.run().then((outcome) => {
      // A pass in flight may have claimed before this draft committed; run again after it.
      if (outcome === 'busy') setTimeout(() => this.kick(), 500).unref();
    });
  }

  /** One pass: fail orphans, keep running drafts alive, start queued ones. */
  async tick(): Promise<void> {
    const failed = await this.drafts.failStale({
      heartbeatMs: STALE_HEARTBEAT_MS,
      queuedMs: MAX_QUEUED_MS,
    });
    if (failed)
      this.logger.warn(`Failed stale strategy drafts: count=${failed}`);
    await this.drafts.heartbeat([...this.running.keys()]);
    while (this.running.size < MAX_PARALLEL) {
      const draft = await this.drafts.claimNext();
      if (!draft) break;
      const controller = new AbortController();
      this.running.set(draft.id, controller);
      const work = this.write(draft, controller.signal).finally(() => {
        this.running.delete(draft.id);
        this.settled.delete(work);
        this.kick();
      });
      this.settled.add(work);
    }
  }

  /** Writes one draft to the end. Never throws: every outcome ends the draft. */
  async write(draft: DraftRow, signal: AbortSignal): Promise<void> {
    const progress = new DraftProgress();
    let saving = Promise.resolve();
    const save = (p: StrategyDraftProgress) => {
      saving = saving
        .then(() =>
          this.drafts.progress(draft.id, p, progress.runId ?? undefined),
        )
        .catch((e: unknown) =>
          this.logger.warn(
            `Draft progress not saved: draftId=${draft.id} error=${errorName(e)}`,
          ),
        );
    };
    let thread: GateThread | null = null;
    try {
      if (!this.models) throw new DraftSetupError('no model gateway');
      const revision = draft.revisesVersionId
        ? await this.revision(draft.revisesVersionId, draft.ownerId)
        : undefined;
      thread = (this.gates ?? startGateThread)({
        historyDir: resolve(this.env.STRATEGY_HISTORY_DIR),
        assets: draft.assets,
      });
      const gates = thread;
      const deps: AuthorDeps = {
        model: this.models(draft.authorModel),
        sandbox: this.sandbox,
        gates: (source, variants) => gates.run(source, variants),
        store: this.versions,
        // A user's draft is private: run history keeps usage and timing only.
        sink: authorAudit(this.sink),
      };
      const { run, saved } = await authorAndSave(deps, {
        ownerId: draft.ownerId,
        thesis: draft.thesis,
        assets: draft.assets,
        cadence: draft.cadence ?? undefined,
        revision,
        signal,
        endUserId: hash(`oren-user:${draft.ownerId}`).slice(0, 24),
        onEvent: (e) => {
          const p = progress.next(e);
          if (p) save(p);
        },
      });
      await saving;
      await this.finish(draft, run, saved?.version.id ?? null, progress);
    } catch (e) {
      await saving;
      this.logger.error(
        `Strategy draft failed: draftId=${draft.id} error=${errorName(e)}`,
      );
      await this.drafts
        .finish(draft.id, 'failed', {
          reason: signal.aborted
            ? 'Oren restarted while drafting this strategy.'
            : 'Something went wrong while drafting this strategy.',
          agentRunId: progress.runId,
          progress: progress.done('stopped'),
        })
        .catch((err: unknown) =>
          this.logger.error(
            `Draft not closed; the sweep will fail it: draftId=${draft.id} error=${errorName(err)}`,
          ),
        );
    } finally {
      await thread?.close().catch(() => undefined);
    }
  }

  private async finish(
    draft: DraftRow,
    run: AgentResult<StrategyAgentOutput>,
    versionId: string | null,
    progress: DraftProgress,
  ) {
    const common = { agentRunId: run.runId };
    if (versionId)
      await this.drafts.finish(draft.id, 'gated', {
        ...common,
        versionId,
        progress: progress.done('passed every gate'),
      });
    else if (run.output?.kind === 'cannot')
      await this.drafts.finish(draft.id, 'declined', {
        ...common,
        reason: run.output.reason,
        progress: progress.done('declined'),
      });
    else
      await this.drafts.finish(draft.id, 'failed', {
        ...common,
        reason: failureReason(run.stopReason, run.error),
        progress: progress.done('stopped'),
      });
    this.logger.log(
      `Strategy draft finished: draftId=${draft.id} runId=${run.runId} stop=${run.stopReason} costUsd=${run.usage.costUsd ?? 'unknown'}`,
    );
  }

  private async revision(versionId: string, ownerId: string) {
    const [card, version] = await Promise.all([
      this.versions.card(versionId, ownerId),
      this.versions.getVersionFor(versionId, ownerId),
    ]);
    return { name: card.name, summary: card.summary, source: version.source };
  }
}

/** The worker cannot write a draft at all, such as without a model gateway. */
export class DraftSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DraftSetupError';
  }
}

const errorName = (e: unknown) => (e instanceof Error ? e.name : 'NonError');
