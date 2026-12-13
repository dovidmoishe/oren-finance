import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AgentModelService } from '../agent/models/agent-models.service';
import type { ChatModelSource } from '../agent/models/agent-models.service';
import { isNyseTradingDay } from '../paper/market-data';
import { checkLine } from './explain';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { WATCH_KINDS } from '../../types/strategy-watch';
import {
  FindingTransitionError,
  StrategyWatchStore,
} from './strategy-watch.store';
import { watchRun } from './watch';
import { writeWatchNote } from './watch-note';

/** Minutes after midnight, New York time, when a trading day's watch may start: after the 16:00 close. */
export const WATCH_AFTER_MINUTES = 16 * 60 + 30;

const nyParts = (d: Date) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
};

/** The New York trading day to watch now, or null before the close or on a closed day. */
export function watchDay(now: Date): string | null {
  const { day, minutes } = nyParts(now);
  if (minutes < WATCH_AFTER_MINUTES) return null;
  return isNyseTradingDay(Date.parse(`${day}T12:00:00Z`)) ? day : null;
}

/**
 * The Watcher (docs/strategy-templates.md, section 10). Once each trading
 * day after the close it reads every running paper run, raises findings from
 * the pure checks in `watch.ts`, lets the agent write a note and an optional
 * change for each new one, and resolves findings that no longer hold. It
 * never changes a run.
 */
@Injectable()
export class StrategyWatcher {
  private readonly log = new Logger(StrategyWatcher.name);

  constructor(
    private readonly store: StrategyWatchStore,
    private readonly runs: StrategyRunStore,
    private readonly versions: StrategyVersionStore,
    /** The model each user picked in chat; the Watcher writes with the same one. */
    @Inject(AgentModelService)
    private readonly models: ChatModelSource | null,
  ) {}

  async tick(now = new Date()) {
    const day = watchDay(now);
    if (!day) return;
    for (const runId of await this.store.claimDue(day)) {
      try {
        await this.watch(runId, now);
        await this.store.finish(runId, day);
      } catch (e) {
        // Class name only: provider messages can carry URLs and keys. The run is tried again next tick.
        this.log.warn({
          msg: 'Strategy watch failed',
          runId,
          error: e instanceof Error ? e.name : 'error',
        });
        await this.store.release(runId);
      }
    }
  }

  /** Resolves a finding that no longer holds; one the user applied or dismissed meanwhile is left as it is. */
  private async resolve(findingId: string) {
    try {
      await this.store.transition(findingId, 'resolved');
    } catch (e) {
      if (!(e instanceof FindingTransitionError)) throw e;
    }
  }

  /** One watch of one run. Exposed for tests and for a manual re-check. */
  async watch(runId: string, now = new Date()) {
    const run = await this.runs.getRun(runId);
    if (run.status === 'ended') return;
    const { decisions, skips } = await this.store.history(runId, now);
    const found = watchRun({
      now,
      run: {
        holds: run.holds,
        limits: run.limits,
        book: run.book,
        createdAt: run.createdAt,
      },
      decisions,
      skips,
    });
    const live = await this.store.live(runId);

    // Only the daily kinds: a drift finding waits for the next monthly retest.
    for (const row of live)
      if (
        WATCH_KINDS.includes(row.kind) &&
        !found.some((f) => f.kind === row.kind)
      )
        await this.resolve(row.id);

    const fresh = found.filter((f) => !live.some((r) => r.kind === f.kind));
    for (const f of found) {
      const row = live.find((r) => r.kind === f.kind);
      if (row?.status === 'open') await this.store.refresh(row.id, f.facts);
    }
    if (!fresh.length) return;

    const [version, card] = await Promise.all([
      this.versions.getVersionFor(run.versionId, run.ownerId),
      this.versions.card(run.versionId, run.ownerId),
    ]);
    const proposalRun = {
      id: run.id,
      name: card.name,
      summary: card.summary,
      assets: run.assets,
      params: run.params,
      paramsSchema: version.paramsSchema,
      limits: run.limits,
    };
    const latestChecks = (decisions[0]?.checks ?? []).map(checkLine);
    // The user's own pick from the chat model picker, or the default when they made none.
    const model = this.models
      ? this.models.chatModel(await this.models.resolve(run.ownerId))
      : null;
    for (const finding of fresh) {
      const note = await writeWatchNote(
        finding,
        proposalRun,
        latestChecks,
        model,
        {
          endUserId: createHash('sha256')
            .update(run.ownerId)
            .digest('hex')
            .slice(0, 32),
          traceId: `watch-${run.id}`,
        },
      );
      if (note.fallback)
        this.log.log({
          msg: 'Strategy watch used the template note',
          runId,
          kind: finding.kind,
          why: note.fallback,
        });
      await this.store.openFinding(
        runId,
        finding,
        { text: note.text, model: note.model },
        note.proposal,
      );
    }
  }
}
