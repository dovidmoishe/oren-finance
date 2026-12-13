import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  StrategyDraftProgress,
  StrategyDraftStatus,
} from '../../types/strategy-drafts';
import { transition } from '../common/state/transition';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { strategyDrafts } from '../database/schema';
import { draftStates } from './draft-states';
import { StrategySecrets } from './secrets';

export type DraftRow = typeof strategyDrafts.$inferSelect;

/** Drafts a user may start in any 24 hours. */
export const DAILY_DRAFT_LIMIT = 5;

/** The user already has a draft in progress; drafts run one at a time. */
export class DraftInProgressError extends ConflictException {
  constructor(readonly draftId: string) {
    super(
      'Oren is still drafting your last strategy. Wait for it to finish, then try again.',
    );
    this.name = 'DraftInProgressError';
  }
}

/** The user reached the daily draft limit. */
export class DraftLimitError extends HttpException {
  constructor() {
    super(
      `You can draft ${DAILY_DRAFT_LIMIT} strategies a day. Try again tomorrow.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
    this.name = 'DraftLimitError';
  }
}

export interface NewDraft {
  ownerId: string;
  threadId: string | null;
  thesis: string;
  assets: string[];
  cadence: string | null;
  revisesVersionId: string | null;
  authorModel: string;
}

interface DraftOutcome {
  reason?: string | null;
  versionId?: string | null;
  agentRunId?: string | null;
  progress?: StrategyDraftProgress;
}

const queued = (at: Date): StrategyDraftProgress => ({
  step: 'queued',
  draft: 0,
  turn: 0,
  label: 'waiting to start',
  updatedAt: at.toISOString(),
});

/**
 * Strategy drafts in Postgres (app memory). One draft at a time per owner
 * (a partial unique index) and at most five a day (counted under a per-owner
 * advisory lock in the same transaction as the insert).
 */
@Injectable()
export class StrategyDraftStore {
  private readonly logger = new Logger(StrategyDraftStore.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly secrets: StrategySecrets,
  ) {}

  /** The thesis is sealed with the owner's key; the returned row has it open. */
  async create(input: NewDraft): Promise<DraftRow> {
    // Sealed before the transaction: sealing may create the owner's key.
    const id = randomUUID();
    const thesis = await this.secrets.seal(
      input.ownerId,
      'strategy_draft.thesis',
      input.thesis,
      id,
    );
    const row = await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${'strategy_drafts:' + input.ownerId}))`,
      );
      const [open] = await tx
        .select({ id: strategyDrafts.id })
        .from(strategyDrafts)
        .where(
          and(
            eq(strategyDrafts.ownerId, input.ownerId),
            eq(strategyDrafts.status, 'drafting'),
          ),
        );
      if (open) throw new DraftInProgressError(open.id);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(strategyDrafts)
        .where(
          and(
            eq(strategyDrafts.ownerId, input.ownerId),
            gt(strategyDrafts.createdAt, sql`now() - interval '1 day'`),
          ),
        );
      if (count >= DAILY_DRAFT_LIMIT) throw new DraftLimitError();
      const now = new Date();
      const [row] = await tx
        .insert(strategyDrafts)
        .values({ ...input, id, thesis, progress: queued(now) })
        .returning();
      return row;
    });
    return { ...row, thesis: input.thesis };
  }

  /** A stored draft with its thesis opened. */
  private async reveal(row: DraftRow): Promise<DraftRow> {
    return {
      ...row,
      thesis: await this.secrets.open(
        row.ownerId,
        'strategy_draft.thesis',
        row.thesis,
        row.id,
      ),
    };
  }

  /** The owner's draft, or 404 (also for someone else's). */
  async get(id: string, ownerId: string): Promise<DraftRow> {
    const [row] = await this.db
      .select()
      .from(strategyDrafts)
      .where(
        and(eq(strategyDrafts.id, id), eq(strategyDrafts.ownerId, ownerId)),
      );
    if (!row) throw new NotFoundException('draft not found');
    return this.reveal(row);
  }

  async list(ownerId: string, limit = 20): Promise<DraftRow[]> {
    const rows = await this.db
      .select()
      .from(strategyDrafts)
      .where(eq(strategyDrafts.ownerId, ownerId))
      .orderBy(desc(strategyDrafts.createdAt))
      .limit(limit);
    return Promise.all(rows.map((row) => this.reveal(row)));
  }

  /**
   * Takes the oldest draft no worker has started. Safe across processes. A
   * draft whose thesis cannot be opened is failed here, so nothing drafts
   * from ciphertext and the draft does not wait for the sweep.
   */
  async claimNext(): Promise<DraftRow | null> {
    const rows = await this.db.execute<{ id: string }>(sql`
      update strategy_drafts set started_at = now(), heartbeat_at = now(), updated_at = now()
      where id = (
        select id from strategy_drafts
        where status = 'drafting' and started_at is null
        order by created_at
        limit 1
        for update skip locked
      )
      returning id`);
    const id = rows[0]?.id;
    if (!id) return null;
    const [row] = await this.db
      .select()
      .from(strategyDrafts)
      .where(eq(strategyDrafts.id, id));
    if (!row) return null;
    try {
      return await this.reveal(row);
    } catch (error) {
      this.logger.error({
        msg: 'claimed draft thesis unreadable; failing the draft',
        draftId: row.id,
        ownerId: row.ownerId,
        error: error instanceof Error ? error.name : 'unknown',
      });
      await this.end(row.id, 'failed', {
        reason: 'Oren could not read this draft. Please start it again.',
      });
      return null;
    }
  }

  /** Records progress; also the heartbeat that keeps the sweep away. */
  async progress(
    id: string,
    progress: StrategyDraftProgress,
    agentRunId?: string,
  ): Promise<void> {
    await this.db
      .update(strategyDrafts)
      .set({
        progress,
        heartbeatAt: new Date(),
        updatedAt: new Date(),
        ...(agentRunId ? { agentRunId } : {}),
      })
      .where(
        and(eq(strategyDrafts.id, id), eq(strategyDrafts.status, 'drafting')),
      );
  }

  async heartbeat(ids: string[]): Promise<void> {
    for (const id of ids)
      await this.db
        .update(strategyDrafts)
        .set({ heartbeatAt: new Date() })
        .where(
          and(eq(strategyDrafts.id, id), eq(strategyDrafts.status, 'drafting')),
        );
  }

  /** Ends a draft. Null when it had already ended (the sweep got there first). */
  async finish(
    id: string,
    to: Exclude<StrategyDraftStatus, 'drafting'>,
    out: DraftOutcome,
  ): Promise<DraftRow | null> {
    const row = await this.end(id, to, out);
    return row && this.reveal(row);
  }

  /** `finish` without opening the thesis, for paths that only need the move. */
  private async end(
    id: string,
    to: Exclude<StrategyDraftStatus, 'drafting'>,
    out: DraftOutcome,
  ): Promise<DraftRow | null> {
    const now = new Date();
    return transition(this.db, {
      table: strategyDrafts,
      machine: draftStates,
      idColumn: strategyDrafts.id,
      stateColumn: strategyDrafts.status,
      stateKey: 'status',
      id,
      to,
      set: {
        reason: out.reason ?? null,
        versionId: out.versionId ?? null,
        ...(out.agentRunId ? { agentRunId: out.agentRunId } : {}),
        ...(out.progress ? { progress: out.progress } : {}),
        finishedAt: now,
        updatedAt: now,
      },
    });
  }

  /**
   * Fails drafts nobody is working on: started ones whose heartbeat stopped
   * (the process restarted mid-draft) and queued ones no worker picked up.
   * Returns how many it failed.
   */
  async failStale(opts: {
    heartbeatMs: number;
    queuedMs: number;
  }): Promise<number> {
    const stale = await this.db
      .select({ id: strategyDrafts.id, startedAt: strategyDrafts.startedAt })
      .from(strategyDrafts)
      .where(
        and(
          eq(strategyDrafts.status, 'drafting'),
          sql`(
            (${strategyDrafts.startedAt} is not null and ${strategyDrafts.heartbeatAt} < now() - make_interval(secs => ${opts.heartbeatMs / 1000}))
            or (${strategyDrafts.startedAt} is null and ${strategyDrafts.createdAt} < now() - make_interval(secs => ${opts.queuedMs / 1000}))
          )`,
        ),
      );
    let failed = 0;
    for (const d of stale) {
      const row = await this.end(d.id, 'failed', {
        reason: d.startedAt
          ? 'Oren restarted while drafting this strategy.'
          : 'Oren could not start drafting this strategy in time.',
      });
      if (row) failed++;
    }
    return failed;
  }

  /** Hides a draft's card. The strategy itself stays, unstarted. */
  async discard(id: string, ownerId: string): Promise<DraftRow> {
    const [row] = await this.db
      .update(strategyDrafts)
      .set({ discardedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(strategyDrafts.id, id),
          eq(strategyDrafts.ownerId, ownerId),
          isNull(strategyDrafts.discardedAt),
          isNotNull(strategyDrafts.finishedAt),
        ),
      )
      .returning();
    if (row) return this.reveal(row);
    const existing = await this.get(id, ownerId);
    if (existing.status === 'drafting')
      throw new ConflictException('This draft is still being written.');
    return existing;
  }
}
