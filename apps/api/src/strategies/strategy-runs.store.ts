import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { priceModeOf, runPriceSources } from './price-modes';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type {
  AssetRef,
  HoldKind,
  PaperRunBook,
  VersionStatus,
} from '../../types/strategies';
import { uiNumberToRaw } from '../common/amount';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import {
  strategies,
  strategyEvents,
  strategyRuns,
  strategyVersions,
} from '../database/schema';
import type { Params } from './contract';
import {
  addHold,
  explainHolds,
  HoldError,
  liftHold,
  runStatus,
  type HoldLifter,
} from './holds';
import {
  defaultLimits,
  describeLimits,
  LIMIT_LABELS,
  LimitsError,
  parseLimits,
  type RunLimits,
} from './limits';
import {
  bump,
  insertEvent,
  lockRun,
  type Tx,
  type RunRow,
  type StrategyEventType,
} from './run-writes';
import { StrategyVersionStore } from './strategy-versions.store';

/** Longest agent name, matching `strategy_runs_name_check`. */
export const AGENT_NAME_MAX = 40;

/** A trimmed name with its whitespace collapsed, or null for a blank one. */
export function agentName(given: string | undefined): string | null {
  const name = given?.replace(/\s+/g, ' ').trim();
  if (!name) return null;
  if (name.length > AGENT_NAME_MAX)
    throw new BadRequestException(
      `An agent name is at most ${AGENT_NAME_MAX} characters`,
    );
  return name;
}

export type { RunRow, StrategyEventType };

/** Versions a run may start on, by mode. A draft has not passed the gates. */
const RUNNABLE: Record<'paper' | 'live', VersionStatus[]> = {
  paper: ['gated', 'paper', 'approved', 'live'],
  live: ['approved', 'live'],
};

/** Paper runs a user can have going at once; each steps hourly on shared quote budgets. */
export const MAX_ACTIVE_RUNS = 12;

/**
 * Strategy runs in Postgres: each run pinned to one version, with its params,
 * limits, holds and paper book, plus the decisions and events every
 * explanation is built from.
 */
@Injectable()
export class StrategyRunStore {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly versions: StrategyVersionStore,
  ) {}

  /** Start a run pinned to one version, with param values inside its bounds. */
  /**
   * The cheap refusals, checked before a start does any provider work: the
   * version must be one this owner may run, and a slot must be free. startRun
   * checks both again, the cap under a lock.
   */
  async assertCanStart(
    ownerId: string,
    versionId: string,
    mode: 'paper' | 'live',
  ) {
    // Only Oren's built-ins, public strategies and the owner's own can run.
    const v = await this.versions.getVersionFor(versionId, ownerId);
    if (!RUNNABLE[mode].includes(v.status))
      throw new BadRequestException(
        `a ${v.status} version cannot start a ${mode} run`,
      );
    const active = await this.db.$count(
      strategyRuns,
      and(eq(strategyRuns.ownerId, ownerId), isNull(strategyRuns.endedAt)),
    );
    if (active >= MAX_ACTIVE_RUNS)
      throw new ConflictException(
        `End a run before starting another (${MAX_ACTIVE_RUNS} active runs)`,
      );
    return v;
  }

  async startRun(input: {
    ownerId: string;
    versionId: string;
    mode: 'paper' | 'live';
    assets: string[];
    params?: Params;
    wallet?: string;
    /** The user's limits; the defaults when absent. */
    limits?: unknown;
    /** Where each ticker trades; required for a paper run. */
    refs?: Record<string, AssetRef>;
    /** Paper runs: starting cash in USD. Default 10,000. */
    startingUsd?: number;
    /** The agent's own name; the strategy's name shows when absent. */
    name?: string;
  }): Promise<RunRow> {
    const v = await this.assertCanStart(
      input.ownerId,
      input.versionId,
      input.mode,
    );
    if (input.mode === 'live' && !input.wallet)
      throw new BadRequestException('a live run needs a wallet');
    const assets = [...new Set(input.assets.map((a) => a.toUpperCase()))];
    if (!assets.length) throw new BadRequestException('a run needs assets');
    const params = this.versions.resolveParams(v, input.params ?? {}, assets);
    const startingUsd = input.startingUsd ?? 10_000;
    let limits: RunLimits;
    try {
      limits =
        input.limits === undefined
          ? defaultLimits(assets, startingUsd)
          : parseLimits(input.limits, assets);
    } catch (e) {
      throw new BadRequestException(
        e instanceof LimitsError ? e.message : 'invalid limits',
      );
    }
    if (input.mode === 'paper') {
      const missing = assets.filter((a) => !input.refs?.[a]);
      if (missing.length)
        throw new BadRequestException(
          `no tradable token with daily price history for ${missing.join(', ')}`,
        );
    }
    const book: PaperRunBook | null =
      input.mode === 'paper'
        ? {
            cashUsdcRaw: uiNumberToRaw(startingUsd, 6).toString(),
            startingUsd,
            positions: {},
            peakUsd: startingUsd,
            previousCloseUsd: null,
            markDay: null,
            lastMarkUsd: startingUsd,
            lastMarkAt: null,
            costs: [],
          }
        : null;
    return this.db.transaction(async (tx) => {
      // One start at a time per owner, so the cap holds under concurrent requests.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${'strategy-runs:' + input.ownerId}, 0))`,
      );
      const active = await tx.$count(
        strategyRuns,
        and(
          eq(strategyRuns.ownerId, input.ownerId),
          isNull(strategyRuns.endedAt),
        ),
      );
      if (active >= MAX_ACTIVE_RUNS)
        throw new ConflictException(
          `End a run before starting another (${MAX_ACTIVE_RUNS} active runs)`,
        );
      const [run] = await tx
        .insert(strategyRuns)
        .values({
          ownerId: input.ownerId,
          wallet: input.wallet ?? null,
          name: agentName(input.name),
          versionId: v.id,
          mode: input.mode,
          assets,
          params,
          limits,
          book,
          refs: input.refs ? pick(input.refs, assets) : null,
          nextAt: input.mode === 'paper' ? new Date() : null,
        })
        .returning();
      const priceMode = priceModeOf(run.refs);
      await insertEvent(
        tx,
        run.id,
        'created',
        {
          versionId: v.id,
          params,
          limits,
          priceMode,
          priceSources: runPriceSources(assets, run.refs),
        },
        `Started a ${input.mode} run of version ${v.version} on ${assets.join(', ')}${book ? ` with $${startingUsd.toLocaleString('en-US')} of paper money` : ''}.${priceMode === 'coingecko_token' ? ' It decides on CoinGecko daily prices of the tokenized stocks, and waits when a price is missing or out of date.' : ''} Limits: ${describeLimits(limits).join('; ')}.`,
      );
      return run;
    });
  }

  /** The owner's runs, newest first, with status and value. */
  async listRuns(ownerId: string) {
    const rows = await this.db
      .select({
        run: strategyRuns,
        strategy: strategies,
        version: strategyVersions,
        // Findings waiting on the user, for the "needs you" mark on each agent.
        openFindings: sql<number>`(select count(*)::int from strategy_findings f where f.run_id = ${strategyRuns.id} and f.status = 'open')`,
        // The agent's latest recorded action, its "what I did last" line.
        latest: sql<{
          type: StrategyEventType;
          explanation: string;
          at: string;
        } | null>`(select json_build_object('type', e.type, 'explanation', e.explanation, 'at', e.at) from strategy_events e where e.run_id = ${strategyRuns.id} order by e.id desc limit 1)`,
      })
      .from(strategyRuns)
      .innerJoin(
        strategyVersions,
        eq(strategyVersions.id, strategyRuns.versionId),
      )
      .innerJoin(strategies, eq(strategies.id, strategyVersions.strategyId))
      .where(eq(strategyRuns.ownerId, ownerId))
      .orderBy(desc(strategyRuns.createdAt));
    return rows.map(({ run, strategy, version, openFindings, latest }) => ({
      id: run.id,
      versionId: run.versionId,
      name: run.name ?? strategy.name,
      strategyName: strategy.name,
      openFindings,
      latest,
      version: version.version,
      mode: run.mode,
      priceMode: priceModeOf(run.refs),
      assets: run.assets,
      status: runStatus(run.holds, run.endedAt),
      holdReasons: explainHolds(run.holds),
      valueUsd: run.book?.lastMarkUsd ?? null,
      startingUsd: run.book?.startingUsd ?? null,
      lastDecisionAt: run.lastDecisionAt,
      createdAt: run.createdAt,
    }));
  }

  /** Names the agent; an empty name goes back to the strategy's. */
  async rename(runId: string, ownerId: string, name: string) {
    return lockRun(this.db, runId, ownerId, async (tx, run) => {
      const [out] = await tx
        .update(strategyRuns)
        // Not a revision: the step never reads the name, so a rename cannot race a step.
        .set({ name: agentName(name), updatedAt: sql`now()` })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      return out;
    });
  }

  /** Ends a run for good. Paper positions stay as they are, for the record. */
  async endRun(runId: string, ownerId: string) {
    return lockRun(this.db, runId, ownerId, async (tx, run) => {
      if (run.endedAt) return run;
      const [out] = await tx
        .update(strategyRuns)
        .set({ endedAt: new Date(), nextAt: null, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await insertEvent(tx, run.id, 'ended', {}, 'You ended this run.');
      return out;
    });
  }

  /**
   * Replaces a run's limits with ones the user approved. This is the only way
   * to lift a stop at a limit: the next mark checks the new limits and stops
   * the run again if they are still broken.
   */
  async setLimits(runId: string, ownerId: string, given: unknown) {
    return lockRun(this.db, runId, ownerId, async (tx, run) => {
      if (run.endedAt) throw new ConflictException('the run has ended');
      return this.writeLimits(tx, run, given);
    });
  }

  /** Replaces the limits of a run already locked in `tx`. */
  private async writeLimits(tx: Tx, run: RunRow, given: unknown) {
    let next: RunLimits;
    try {
      next = parseLimits(given, run.assets);
    } catch (e) {
      throw new BadRequestException(
        e instanceof LimitsError ? e.message : 'invalid limits',
      );
    }
    const before = run.limits;
    const lines = (l: RunLimits) => describeLimits(l);
    const keys = Object.keys(LIMIT_LABELS) as (keyof typeof LIMIT_LABELS)[];
    const changed: string[] = [];
    keys.forEach((k, i) => {
      if (JSON.stringify(before[k]) === JSON.stringify(next[k])) return;
      const value = (l: RunLimits) =>
        lines(l)[i].substring(LIMIT_LABELS[k].length + 2);
      changed.push(
        `${LIMIT_LABELS[k].toLowerCase()} from ${value(before)} to ${value(next)}`,
      );
    });
    if (!changed.length) return run;
    let holds = run.holds;
    let lifted = false;
    if (holds.some((h) => h.kind === 'limit')) {
      holds = liftHold(holds, 'limit', 'new_limits').holds;
      lifted = true;
    }
    const [out] = await tx
      .update(strategyRuns)
      .set({
        limits: next,
        paramsRevision: run.paramsRevision + 1,
        holds,
        nextAt: lifted ? new Date() : run.nextAt,
        ...bump(run),
      })
      .where(eq(strategyRuns.id, run.id))
      .returning();
    await insertEvent(
      tx,
      run.id,
      'limits',
      { before, after: next },
      `You changed ${changed.join('; ')}.${lifted ? ' The stop at a limit is lifted; the run checks the new limits at its next step.' : ''}`,
    );
    return out;
  }

  async getRun(runId: string, ownerId?: string) {
    const [run] = await this.db
      .select()
      .from(strategyRuns)
      .where(eq(strategyRuns.id, runId));
    if (!run || (ownerId !== undefined && run.ownerId !== ownerId))
      throw new NotFoundException('run not found');
    return {
      ...run,
      status: runStatus(run.holds, run.endedAt),
      holdReasons: explainHolds(run.holds),
    };
  }

  /** Change param values within the version's bounds. Recorded as a new params revision. */
  async setParams(runId: string, ownerId: string, given: Params) {
    return lockRun(this.db, runId, ownerId, async (tx, run) => {
      if (run.endedAt) throw new ConflictException('the run has ended');
      return this.writeParams(tx, run, given);
    });
  }

  /**
   * Locks the run and hands `fn` writers bound to the same transaction, for a
   * change that must commit, or fail, together with other rows (such as a
   * Watcher finding moving to applied).
   */
  async changeLocked<T>(
    runId: string,
    ownerId: string,
    fn: (
      tx: Tx,
      run: RunRow,
      write: {
        params: (run: RunRow, given: Params) => Promise<RunRow>;
        limits: (run: RunRow, given: unknown) => Promise<RunRow>;
      },
    ) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction(async (tx) => {
      const [run] = await tx
        .select()
        .from(strategyRuns)
        .where(eq(strategyRuns.id, runId))
        .for('update');
      if (!run || run.ownerId !== ownerId)
        throw new NotFoundException('run not found');
      if (run.endedAt) throw new ConflictException('the run has ended');
      return fn(tx, run, {
        params: (r, given) => this.writeParams(tx, r, given),
        limits: (r, given) => this.writeLimits(tx, r, given),
      });
    });
  }

  /** Changes the params of a run already locked in `tx`. */
  private async writeParams(tx: Tx, run: RunRow, given: Params) {
    const v = await this.versions.getVersionFor(run.versionId, run.ownerId);
    const params = this.versions.resolveParams(
      v,
      { ...run.params, ...given },
      run.assets,
    );
    const changed = Object.keys(params).filter(
      (k) => params[k] !== run.params[k],
    );
    if (!changed.length) return run;
    const [out] = await tx
      .update(strategyRuns)
      .set({
        params,
        paramsRevision: run.paramsRevision + 1,
        ...bump(run),
      })
      .where(eq(strategyRuns.id, run.id))
      .returning();
    await insertEvent(
      tx,
      run.id,
      'params',
      { from: run.params, to: params, revision: out.paramsRevision },
      `Changed ${changed.map((k) => `${v.paramsSchema[k].label.toLowerCase()} from ${run.params[k]} to ${params[k]}`).join('; ')}.`,
    );
    return out;
  }

  /** Hold a run. `ownerId` is required for a user's pause; system holds pass none. */
  async hold(
    runId: string,
    kind: HoldKind,
    cause: string,
    ownerId?: string,
    /** A fuller explanation than the cause alone, such as what was sold. */
    explanation?: string,
  ) {
    if (kind === 'user' && !ownerId)
      throw new BadRequestException('a pause comes from the run owner');
    return lockRun(this.db, runId, ownerId, async (tx, run) => {
      const next = addHold(run.holds, kind, cause, new Date());
      if (!next.changed) return run;
      const [out] = await tx
        .update(strategyRuns)
        .set({ holds: next.holds, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await insertEvent(
        tx,
        run.id,
        'hold',
        { hold: kind, cause },
        explanation ??
          explainHolds(next.holds.filter((h) => h.kind === kind))[0],
      );
      return out;
    });
  }

  /** Lift a hold. A resume (`user`) lifts only a pause; a limit hold needs new limits. */
  async lift(runId: string, kind: HoldKind, by: HoldLifter, ownerId?: string) {
    if (by === 'user' && !ownerId)
      throw new BadRequestException('a resume comes from the run owner');
    return lockRun(this.db, runId, ownerId, async (tx, run) => {
      let next: ReturnType<typeof liftHold>;
      try {
        next = liftHold(run.holds, kind, by);
      } catch (e) {
        if (e instanceof HoldError) throw new ForbiddenException(e.message);
        throw e;
      }
      if (!next.changed) return run;
      const [out] = await tx
        .update(strategyRuns)
        .set({ holds: next.holds, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await insertEvent(
        tx,
        run.id,
        'release',
        { hold: kind, by },
        next.holds.length
          ? `Lifted the ${kind} hold. Still held: ${explainHolds(next.holds).join('; ')}.`
          : `Lifted the ${kind} hold. The run steps again.`,
      );
      return out;
    });
  }

  /** Oren's kill switch: hold every run that has not ended. Orders are cancelled after. */
  async killAll(cause: string): Promise<number> {
    const runs = await this.db
      .select({ id: strategyRuns.id })
      .from(strategyRuns)
      .where(isNull(strategyRuns.endedAt));
    for (const r of runs) await this.hold(r.id, 'kill', cause);
    return runs.length;
  }

  async events(runId: string, ownerId: string, limit = 100) {
    await this.getRun(runId, ownerId);
    return this.db
      .select()
      .from(strategyEvents)
      .where(eq(strategyEvents.runId, runId))
      .orderBy(desc(strategyEvents.id))
      .limit(Math.min(500, limit));
  }

  /**
   * The run's fills, oldest first, at most `cap` of the newest. `complete`
   * is false when older fills were left out, so costs built from them are
   * not trusted.
   */
  async fills(runId: string, ownerId: string, cap = 2_000) {
    await this.getRun(runId, ownerId);
    const rows = await this.db
      .select({ at: strategyEvents.at, payload: strategyEvents.payload })
      .from(strategyEvents)
      .where(
        and(eq(strategyEvents.runId, runId), eq(strategyEvents.type, 'fill')),
      )
      .orderBy(desc(strategyEvents.id))
      .limit(cap + 1);
    return {
      fills: rows.slice(0, cap).reverse(),
      complete: rows.length <= cap,
    };
  }
}

const pick = <T>(o: Record<string, T>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, o[k]]));
