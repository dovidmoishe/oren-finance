import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, lt, lte, sql } from 'drizzle-orm';
import type { PaperBook, PaperJournalEntry } from '../../types/paper';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { paperEvents, paperRuns } from '../database/schema';
import type { Strategy } from './strategy';

export type PaperRun = typeof paperRuns.$inferSelect;
type PaperTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const MAX_ACTIVE_RUNS = 12;
const DUE_BATCH = 16;
const EVENTS_PAGE = 100;

function lockOwner(tx: PaperTransaction, owner: string) {
  return tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${'paper:' + owner}, 0))`,
  );
}

async function requireAvailableSlot(tx: PaperTransaction, owner: string) {
  const count = await tx.$count(
    paperRuns,
    and(eq(paperRuns.ownerId, owner), eq(paperRuns.active, true)),
  );
  if (count >= MAX_ACTIVE_RUNS)
    throw new ConflictException(
      'Pause a trial before starting another (12 active runs)',
    );
}

const owned = (owner: string, id: string) =>
  and(eq(paperRuns.id, id), eq(paperRuns.ownerId, owner));

const identity = (owner: string, assetId: string, strategy: Strategy) =>
  and(
    eq(paperRuns.ownerId, owner),
    eq(paperRuns.assetId, assetId),
    eq(paperRuns.strategy, strategy),
  );

/** The claim a worker pass holds: still active and not claimed again since. */
const claimOf = (run: PaperRun) =>
  and(
    eq(paperRuns.id, run.id),
    eq(paperRuns.active, true),
    eq(paperRuns.revision, run.revision),
  );

/** `paper_runs` and `paper_events`: the paper lab's books and their evidence. */
@Injectable()
export class PaperRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  listByOwner(owner: string) {
    return this.db
      .select()
      .from(paperRuns)
      .where(eq(paperRuns.ownerId, owner))
      .orderBy(desc(paperRuns.createdAt));
  }

  async findByIdentity(
    owner: string,
    assetId: string,
    strategy: Strategy,
  ): Promise<PaperRun | undefined> {
    const [run] = await this.db
      .select()
      .from(paperRuns)
      .where(identity(owner, assetId, strategy));
    return run;
  }

  /**
   * Creates the owner's run for this asset and strategy, or returns the one a
   * concurrent start created. Serialized per owner, within the active-run cap.
   */
  create(input: {
    owner: string;
    assetId: string;
    strategy: Strategy;
    mint: string;
    book: PaperBook;
  }): Promise<PaperRun> {
    return this.db.transaction(async (tx) => {
      await lockOwner(tx, input.owner);
      const [repeated] = await tx
        .select()
        .from(paperRuns)
        .where(identity(input.owner, input.assetId, input.strategy));
      if (repeated) return repeated;
      await requireAvailableSlot(tx, input.owner);
      const [run] = await tx
        .insert(paperRuns)
        .values({
          ownerId: input.owner,
          assetId: input.assetId,
          strategy: input.strategy,
          mint: input.mint,
          book: input.book,
          liquidationEquityUsdcRaw: input.book.cash,
        })
        .returning();
      return run;
    });
  }

  async findOwned(owner: string, id: string): Promise<PaperRun | undefined> {
    const [run] = await this.db
      .select()
      .from(paperRuns)
      .where(owned(owner, id));
    return run;
  }

  /** The newest events up to the run's last recorded bar, optionally before a bar. */
  events(runId: string, lastBar: number, before?: number) {
    return this.db
      .select()
      .from(paperEvents)
      .where(
        and(
          eq(paperEvents.runId, runId),
          lte(paperEvents.barTime, lastBar),
          before === undefined ? undefined : lt(paperEvents.barTime, before),
        ),
      )
      .orderBy(desc(paperEvents.barTime))
      .limit(EVENTS_PAGE);
  }

  /**
   * Pauses or resumes an owned run. Returns undefined when the owner has no
   * such run. Resuming stays within the active-run cap.
   */
  setActive(
    owner: string,
    id: string,
    active: boolean,
  ): Promise<PaperRun | undefined> {
    return this.db.transaction(async (tx) => {
      await lockOwner(tx, owner);
      const [current] = await tx
        .select()
        .from(paperRuns)
        .where(owned(owner, id));
      if (!current || current.active === active) return current;
      if (active) await requireAvailableSlot(tx, owner);
      const [updated] = await tx
        .update(paperRuns)
        .set({
          active,
          nextAt: new Date(),
          revision: sql`${paperRuns.revision}+1`,
        })
        .where(owned(owner, id))
        .returning();
      return updated;
    });
  }

  due(owner?: string) {
    return this.db
      .select()
      .from(paperRuns)
      .where(
        and(
          eq(paperRuns.active, true),
          lte(paperRuns.nextAt, new Date()),
          owner ? eq(paperRuns.ownerId, owner) : undefined,
        ),
      )
      .orderBy(asc(paperRuns.nextAt))
      .limit(DUE_BATCH);
  }

  /**
   * Claims a due run for one pass by bumping its revision, and holds it off for
   * `leaseMs`. Undefined when another pass claimed it, or it was paused.
   */
  async claim(
    candidate: PaperRun,
    leaseMs: number,
  ): Promise<PaperRun | undefined> {
    const [run] = await this.db
      .update(paperRuns)
      .set({
        revision: sql`${paperRuns.revision}+1`,
        nextAt: new Date(Date.now() + leaseMs),
      })
      .where(
        and(
          eq(paperRuns.id, candidate.id),
          eq(paperRuns.revision, candidate.revision),
          eq(paperRuns.active, true),
          lte(paperRuns.nextAt, new Date()),
        ),
      )
      .returning();
    return run;
  }

  /** Reschedules a claimed run, recording why when a pass failed. */
  async reschedule(run: PaperRun, nextAt: Date, lastError?: string) {
    await this.db
      .update(paperRuns)
      .set(lastError === undefined ? { nextAt } : { nextAt, lastError })
      .where(claimOf(run));
  }

  /**
   * Saves a claimed run's new state and its journal entry together. Nothing is
   * written when the claim was lost (paused or claimed again meanwhile).
   */
  async recordObservation(
    run: PaperRun,
    update: Pick<
      PaperRun,
      | 'book'
      | 'liquidationEquityUsdcRaw'
      | 'valuedAt'
      | 'lastBar'
      | 'nextAt'
      | 'lastError'
    >,
    event: { barTime: number; observedAt: Date; evidence: PaperJournalEntry },
  ) {
    await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(paperRuns)
        .set(update)
        .where(claimOf(run))
        .returning({ id: paperRuns.id });
      if (!updated.length) return;
      await tx.insert(paperEvents).values({ runId: run.id, ...event });
    });
  }
}
