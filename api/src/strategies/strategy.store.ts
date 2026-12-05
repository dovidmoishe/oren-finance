import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, isNull, lte, max, sql } from 'drizzle-orm';
import type {
  AssetRef,
  GateReport,
  HoldKind,
  PaperRunBook,
  RulesCard,
  StrategyAuthorKind,
  VersionAuthoring,
  VersionStatus,
} from '../../types/strategies';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import {
  strategies,
  strategyDecisions,
  strategyEvents,
  strategyRuns,
  strategyVersions,
  type StrategyEventType,
} from '../database/schema';
import { BUILTINS } from './builtin';
import {
  type Decision,
  type Params,
  type StrategyContext,
  type StrategyState,
  resolveParams,
  StrategyError,
} from './contract';
import {
  addHold,
  explainHolds,
  HoldError,
  liftHold,
  runStatus,
  type HoldLifter,
} from './holds';
import { explainChange } from './explain';
import { rulesCard } from './report';
import {
  defaultLimits,
  describeLimits,
  LIMIT_LABELS,
  LimitsError,
  parseLimits,
  type RunLimits,
} from './limits';
import type { StrategySandbox } from './sandbox';

export const STRATEGY_SANDBOX = Symbol('STRATEGY_SANDBOX');

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type RunRow = typeof strategyRuns.$inferSelect;
export type VersionRow = typeof strategyVersions.$inferSelect;

/** Versions a run may start on, by mode. A draft has not passed the gates. */
const RUNNABLE: Record<'paper' | 'live', VersionStatus[]> = {
  paper: ['gated', 'paper', 'approved', 'live'],
  live: ['approved', 'live'],
};

/**
 * Strategy templates in Postgres (app memory; the chain stays the ledger):
 * strategies, immutable versions with gate reports, runs with holds, and the
 * decisions and events every explanation is built from.
 */
@Injectable()
export class StrategyStore {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(STRATEGY_SANDBOX) private readonly sandbox: StrategySandbox,
  ) {}

  /** The built-in's strategy and current version, created on first use. */
  async ensureBuiltin(slug: string): Promise<VersionRow> {
    const builtin = BUILTINS[slug];
    if (!builtin) throw new NotFoundException(`no built-in ${slug}`);
    return this.db.transaction(async (tx) => {
      await tx
        .insert(strategies)
        .values({
          authorKind: 'oren',
          slug,
          name: builtin.name,
          summary: builtin.summary,
          visibility: 'public',
        })
        .onConflictDoNothing({ target: strategies.slug });
      const [s] = await tx
        .select()
        .from(strategies)
        .where(eq(strategies.slug, slug));
      const hash = sha256(builtin.source);
      const [existing] = await tx
        .select()
        .from(strategyVersions)
        .where(
          and(
            eq(strategyVersions.strategyId, s.id),
            eq(strategyVersions.sha256, hash),
          ),
        );
      return (
        existing ??
        this.insertVersion(tx, s.id, builtin.source, {
          changelog: 'Built-in.',
          authoring: { model: null, attempts: 1, thesis: null },
        })
      );
    });
  }

  /** A new strategy with its first version, as a draft. */
  async createStrategy(input: {
    ownerId: string;
    authorKind: Exclude<StrategyAuthorKind, 'oren'>;
    name: string;
    summary: string;
    thesis: string | null;
    source: string;
    authoring: VersionAuthoring;
  }): Promise<VersionRow> {
    this.compile(input.source);
    return this.db.transaction(async (tx) => {
      const [s] = await tx
        .insert(strategies)
        .values({
          authorKind: input.authorKind,
          ownerId: input.ownerId,
          name: input.name.trim().slice(0, 120),
          summary: input.summary.trim().slice(0, 600),
          thesis: input.thesis,
        })
        .returning();
      return this.insertVersion(tx, s.id, input.source, {
        changelog: 'First version.',
        authoring: input.authoring,
      });
    });
  }

  /** A new version of an owned strategy. The same code twice is refused. */
  async addVersion(
    ownerId: string,
    strategyId: string,
    input: { source: string; changelog: string; authoring: VersionAuthoring },
  ): Promise<VersionRow> {
    this.compile(input.source);
    return this.db.transaction(async (tx) => {
      const [s] = await tx
        .select()
        .from(strategies)
        .where(eq(strategies.id, strategyId))
        .for('update');
      if (!s) throw new NotFoundException('strategy not found');
      if (s.ownerId !== ownerId)
        throw new ForbiddenException('not your strategy');
      return this.insertVersion(tx, s.id, input.source, input);
    });
  }

  /** Store a version's gate report (once) and mark it gated when every gate passed. */
  async recordGates(versionId: string, report: GateReport) {
    const [v] = await this.db
      .select()
      .from(strategyVersions)
      .where(eq(strategyVersions.id, versionId));
    if (!v) throw new NotFoundException('version not found');
    if (report.hash !== v.sha256)
      throw new BadRequestException('the report is for different code');
    if (v.gateReport) throw new ConflictException('already gated');
    const [out] = await this.db
      .update(strategyVersions)
      .set({
        gateReport: report,
        status: report.passed && v.status === 'draft' ? 'gated' : v.status,
      })
      .where(
        and(
          eq(strategyVersions.id, versionId),
          isNull(strategyVersions.gateReport),
        ),
      )
      .returning();
    if (!out) throw new ConflictException('already gated');
    return out;
  }

  /**
   * Saves a strategy the agent wrote and that passed the gates: a new
   * strategy, version 1 with the agent's declared changes, and its gate
   * report, so it is `gated` and can start a paper run. The report is
   * checked against the code again here; the agent's word is not enough.
   */
  async saveAuthored(input: {
    ownerId: string;
    thesis: string;
    name: string;
    summary: string;
    source: string;
    report: GateReport;
    changes: string[];
    model: string;
    agentRunId?: string;
    promptVersion?: string;
  }): Promise<{ version: VersionRow; card: RulesCard }> {
    if (!input.report.passed)
      throw new BadRequestException('only code that passed the gates is saved');
    if (sha256(input.source) !== input.report.hash)
      throw new BadRequestException('the report is for different code');
    const draft = await this.createStrategy({
      ownerId: input.ownerId,
      authorKind: 'agent',
      name: input.name,
      summary: input.summary,
      thesis: input.thesis,
      source: input.source,
      authoring: {
        model: input.model,
        attempts: input.report.variantsTried,
        thesis: input.thesis,
        changes: input.changes,
        ...(input.agentRunId ? { agentRunId: input.agentRunId } : {}),
        ...(input.promptVersion ? { promptVersion: input.promptVersion } : {}),
      },
    });
    const version = await this.recordGates(draft.id, input.report);
    return { version, card: await this.card(version.id, input.ownerId) };
  }

  /** The rules card a user approves, rebuilt from what is stored: schema, gate report and declared changes. */
  async card(versionId: string, ownerId?: string): Promise<RulesCard> {
    const [row] = await this.db
      .select({ version: strategyVersions, strategy: strategies })
      .from(strategyVersions)
      .innerJoin(strategies, eq(strategies.id, strategyVersions.strategyId))
      .where(eq(strategyVersions.id, versionId));
    if (
      !row ||
      (ownerId !== undefined &&
        row.strategy.ownerId !== null &&
        row.strategy.ownerId !== ownerId &&
        row.strategy.visibility !== 'public')
    )
      throw new NotFoundException('version not found');
    const report = row.version.gateReport;
    if (!report) throw new ConflictException('this version has not been gated');
    return rulesCard({
      name: row.strategy.name,
      summary: row.strategy.summary,
      schema: row.version.paramsSchema,
      params: report.defaults ?? {},
      checks: report.latest?.checks ?? [],
      report,
      changesFromThesis: row.version.authoring?.changes ?? [],
    });
  }

  async getVersion(versionId: string) {
    const [v] = await this.db
      .select()
      .from(strategyVersions)
      .where(eq(strategyVersions.id, versionId));
    if (!v) throw new NotFoundException('version not found');
    return v;
  }

  /** Start a run pinned to one version, with param values inside its bounds. */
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
  }): Promise<RunRow> {
    const v = await this.getVersion(input.versionId);
    if (!RUNNABLE[input.mode].includes(v.status))
      throw new BadRequestException(
        `a ${v.status} version cannot start a ${input.mode} run`,
      );
    if (input.mode === 'live' && !input.wallet)
      throw new BadRequestException('a live run needs a wallet');
    const assets = [...new Set(input.assets.map((a) => a.toUpperCase()))];
    if (!assets.length) throw new BadRequestException('a run needs assets');
    const params = this.params(v, input.params ?? {}, assets);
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
            cashUsdcRaw: String(Math.round(startingUsd * 1e6)),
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
      const [run] = await tx
        .insert(strategyRuns)
        .values({
          ownerId: input.ownerId,
          wallet: input.wallet ?? null,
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
      await this.event(
        tx,
        run.id,
        'created',
        { versionId: v.id, params, limits },
        `Started a ${input.mode} run of version ${v.version} on ${assets.join(', ')}${book ? ` with $${startingUsd.toLocaleString('en-US')} of paper money` : ''}. Limits: ${describeLimits(limits).join('; ')}.`,
      );
      return run;
    });
  }

  /** A built-in with its shipped gate report recorded, so it can start a paper run. */
  async publishBuiltin(slug: string): Promise<VersionRow> {
    const v = await this.ensureBuiltin(slug);
    const report = BUILTINS[slug].report;
    if (v.gateReport || !report || report.hash !== v.sha256) return v;
    return this.recordGates(v.id, report).catch(async (e) => {
      if (e instanceof ConflictException) return this.getVersion(v.id);
      throw e;
    });
  }

  /** Oren's built-ins and the owner's own strategies, each with its latest version. */
  async listStrategies(ownerId: string) {
    for (const slug of Object.keys(BUILTINS)) await this.publishBuiltin(slug);
    const rows = await this.db
      .select({ strategy: strategies, version: strategyVersions })
      .from(strategies)
      .innerJoin(
        strategyVersions,
        eq(strategyVersions.strategyId, strategies.id),
      )
      .where(
        sql`(${strategies.ownerId} = ${ownerId} or ${strategies.authorKind} = 'oren')`,
      )
      .orderBy(desc(strategies.createdAt), desc(strategyVersions.version));
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows)
      if (!latest.has(r.strategy.id)) latest.set(r.strategy.id, r);
    return [...latest.values()].map(({ strategy, version }) => ({
      id: strategy.id,
      slug: strategy.slug,
      name: strategy.name,
      summary: strategy.summary,
      authorKind: strategy.authorKind,
      thesis: strategy.thesis,
      versionId: version.id,
      version: version.version,
      status: version.status,
      model: version.authoring?.model ?? null,
      changes: version.authoring?.changes ?? [],
      costPctPerYear: version.gateReport?.costPctPerYear ?? null,
      defaultAssets: strategy.slug
        ? (BUILTINS[strategy.slug]?.assets ?? version.gateReport?.assets ?? [])
        : (version.gateReport?.assets ?? []),
      createdAt: version.createdAt,
    }));
  }

  /** A version as the user sees it: its card, its code and what it runs on. */
  async versionView(versionId: string, ownerId: string) {
    const card = await this.card(versionId, ownerId);
    const v = await this.getVersion(versionId);
    return {
      id: v.id,
      version: v.version,
      status: v.status,
      source: v.source,
      paramsSchema: v.paramsSchema,
      card,
      defaultAssets: v.gateReport?.assets ?? [],
      report: v.gateReport,
    };
  }

  /** The owner's runs, newest first, with status and value. */
  async listRuns(ownerId: string) {
    const rows = await this.db
      .select({
        run: strategyRuns,
        strategy: strategies,
        version: strategyVersions,
      })
      .from(strategyRuns)
      .innerJoin(
        strategyVersions,
        eq(strategyVersions.id, strategyRuns.versionId),
      )
      .innerJoin(strategies, eq(strategies.id, strategyVersions.strategyId))
      .where(eq(strategyRuns.ownerId, ownerId))
      .orderBy(desc(strategyRuns.createdAt));
    return rows.map(({ run, strategy, version }) => ({
      id: run.id,
      name: strategy.name,
      version: version.version,
      mode: run.mode,
      assets: run.assets,
      status: runStatus(run.holds, run.endedAt),
      holdReasons: explainHolds(run.holds),
      valueUsd: run.book?.lastMarkUsd ?? null,
      startingUsd: run.book?.startingUsd ?? null,
      lastDecisionAt: run.lastDecisionAt,
      createdAt: run.createdAt,
    }));
  }

  /** Ends a run for good. Paper positions stay as they are, for the record. */
  async endRun(runId: string, ownerId: string) {
    return this.mutate(runId, ownerId, async (tx, run) => {
      if (run.endedAt) return run;
      const [out] = await tx
        .update(strategyRuns)
        .set({ endedAt: new Date(), nextAt: null, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await this.event(tx, run.id, 'ended', {}, 'You ended this run.');
      return out;
    });
  }

  /**
   * Claims paper runs that are due, for one worker at a time: each claimed
   * run's next step moves `leaseMs` ahead, so another tick skips it while
   * this one works.
   */
  async claimDue(limit = 8, leaseMs = 10 * 60_000): Promise<RunRow[]> {
    return this.db.transaction(async (tx) => {
      const due = await tx
        .select()
        .from(strategyRuns)
        .where(
          and(
            eq(strategyRuns.mode, 'paper'),
            isNull(strategyRuns.endedAt),
            lte(strategyRuns.nextAt, new Date()),
          ),
        )
        .orderBy(asc(strategyRuns.nextAt))
        .limit(limit)
        .for('update', { skipLocked: true });
      if (!due.length) return [];
      const lease = new Date(Date.now() + leaseMs);
      return Promise.all(
        due.map(async (run) => {
          const [out] = await tx
            .update(strategyRuns)
            .set({ nextAt: lease })
            .where(eq(strategyRuns.id, run.id))
            .returning();
          return out;
        }),
      );
    });
  }

  /** Saves a paper step: the book, when to step next, and what happened. */
  async saveStep(
    runId: string,
    step: {
      book: PaperRunBook;
      nextAt: Date;
      events: {
        type: StrategyEventType;
        payload: Record<string, unknown>;
        explanation: string;
      }[];
    },
  ) {
    return this.mutate(runId, undefined, async (tx, run) => {
      for (const e of step.events)
        await this.event(tx, run.id, e.type, e.payload, e.explanation);
      const [out] = await tx
        .update(strategyRuns)
        .set({ book: step.book, nextAt: step.nextAt, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      return out;
    });
  }

  /** Appends events outside a step, such as the summary of the day before. */
  async addEvents(
    runId: string,
    events: {
      type: StrategyEventType;
      payload: Record<string, unknown>;
      explanation: string;
    }[],
  ) {
    if (!events.length) return;
    await this.db.transaction(async (tx) => {
      for (const e of events)
        await this.event(tx, runId, e.type, e.payload, e.explanation);
    });
  }

  /** Clears a hold the system placed itself (fresh prices, an open market). */
  async liftSystemHold(runId: string, kind: 'feed' | 'market') {
    return this.mutate(runId, undefined, async (tx, run) => {
      if (!run.holds.some((h) => h.kind === kind)) return run;
      const { holds } = liftHold(run.holds, kind, 'system');
      const [out] = await tx
        .update(strategyRuns)
        .set({ holds, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await this.event(
        tx,
        run.id,
        'release',
        { hold: kind },
        kind === 'feed'
          ? 'Prices are fresh again; the run steps again.'
          : 'The market is open again; the run steps again.',
      );
      return out;
    });
  }

  /** The latest recorded decision, for explaining fills. */
  async lastDecision(runId: string) {
    const [d] = await this.db
      .select()
      .from(strategyDecisions)
      .where(eq(strategyDecisions.runId, runId))
      .orderBy(desc(strategyDecisions.at))
      .limit(1);
    return d ?? null;
  }

  /**
   * Replaces a run's limits with ones the user approved. This is the only way
   * to lift a stop at a limit: the next mark checks the new limits and stops
   * the run again if they are still broken.
   */
  async setLimits(runId: string, ownerId: string, given: unknown) {
    return this.mutate(runId, ownerId, async (tx, run) => {
      if (run.endedAt) throw new ConflictException('the run has ended');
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
          holds,
          nextAt: lifted ? new Date() : run.nextAt,
          ...bump(run),
        })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await this.event(
        tx,
        run.id,
        'limits',
        { before, after: next },
        `You changed ${changed.join('; ')}.${lifted ? ' The stop at a limit is lifted; the run checks the new limits at its next step.' : ''}`,
      );
      return out;
    });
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
    return this.mutate(runId, ownerId, async (tx, run) => {
      const v = await this.getVersion(run.versionId);
      const params = this.params(v, { ...run.params, ...given }, run.assets);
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
      await this.event(
        tx,
        run.id,
        'params',
        { from: run.params, to: params, revision: out.paramsRevision },
        `Changed ${changed.map((k) => `${v.paramsSchema[k].label.toLowerCase()} from ${run.params[k]} to ${params[k]}`).join('; ')}.`,
      );
      return out;
    });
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
    return this.mutate(runId, ownerId, async (tx, run) => {
      const next = addHold(run.holds, kind, cause, new Date());
      if (!next.changed) return run;
      const [out] = await tx
        .update(strategyRuns)
        .set({ holds: next.holds, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      await this.event(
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
    return this.mutate(runId, ownerId, async (tx, run) => {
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
      await this.event(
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

  /**
   * Record one decision and carry its state. Refused while the run is held or
   * if the state handed in is not the run's current state.
   */
  async recordDecision(
    runId: string,
    input: {
      at: Date;
      ctx: StrategyContext;
      stateIn: StrategyState;
      decision: Decision;
      paramsRevision: number;
    },
  ) {
    return this.mutate(runId, undefined, async (tx, run) => {
      const status = runStatus(run.holds, run.endedAt);
      if (status !== 'running')
        throw new ConflictException(`the run is ${status}`);
      if (input.paramsRevision !== run.paramsRevision)
        throw new ConflictException('params changed since this decision');
      if (JSON.stringify(input.stateIn) !== JSON.stringify(run.state ?? null))
        throw new ConflictException('decided from stale state');
      if (run.lastDecisionAt && input.at <= run.lastDecisionAt)
        throw new ConflictException('a later decision is already recorded');
      const d = input.decision;
      const [previous] = await tx
        .select({
          targets: strategyDecisions.targets,
          checks: strategyDecisions.checks,
        })
        .from(strategyDecisions)
        .where(eq(strategyDecisions.runId, run.id))
        .orderBy(desc(strategyDecisions.at))
        .limit(1);
      await tx.insert(strategyDecisions).values({
        runId: run.id,
        at: input.at,
        versionId: run.versionId,
        paramsRevision: run.paramsRevision,
        contextDigest: sha256(JSON.stringify(input.ctx)),
        targets: d.targets,
        checks: d.checks,
        stateIn: input.stateIn,
        stateOut: d.state,
      });
      const [out] = await tx
        .update(strategyRuns)
        .set({ state: d.state, lastDecisionAt: input.at, ...bump(run) })
        .where(eq(strategyRuns.id, run.id))
        .returning();
      // Every decision is in strategy_decisions; the event log keeps the ones that changed something.
      const change = explainChange(previous ?? null, d);
      if (change)
        await this.event(
          tx,
          run.id,
          'decision',
          { at: input.at.toISOString(), targets: d.targets },
          change,
        );
      return out;
    });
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

  private compile(source: string) {
    try {
      return this.sandbox.load(source);
    } catch (e) {
      if (e instanceof StrategyError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  private params(v: VersionRow, given: Params, assets: string[]) {
    try {
      return resolveParams(v.paramsSchema, given, assets);
    } catch (e) {
      if (e instanceof StrategyError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  private async insertVersion(
    tx: Tx,
    strategyId: string,
    source: string,
    input: { changelog: string; authoring: VersionAuthoring },
  ): Promise<VersionRow> {
    const loaded = this.compile(source);
    const [dup] = await tx
      .select({ version: strategyVersions.version })
      .from(strategyVersions)
      .where(
        and(
          eq(strategyVersions.strategyId, strategyId),
          eq(strategyVersions.sha256, loaded.hash),
        ),
      );
    if (dup) throw new ConflictException(`same code as version ${dup.version}`);
    const [{ latest }] = await tx
      .select({ latest: max(strategyVersions.version) })
      .from(strategyVersions)
      .where(eq(strategyVersions.strategyId, strategyId));
    const [v] = await tx
      .insert(strategyVersions)
      .values({
        strategyId,
        version: (latest ?? 0) + 1,
        source,
        sha256: loaded.hash,
        paramsSchema: loaded.schema,
        changelog: input.changelog.slice(0, 2000),
        authoring: input.authoring,
      })
      .returning();
    return v;
  }

  /** Lock the run, check ownership, apply a change. */
  private mutate(
    runId: string,
    ownerId: string | undefined,
    fn: (tx: Tx, run: RunRow) => Promise<RunRow>,
  ) {
    return this.db.transaction(async (tx) => {
      const [run] = await tx
        .select()
        .from(strategyRuns)
        .where(eq(strategyRuns.id, runId))
        .for('update');
      if (!run || (ownerId !== undefined && run.ownerId !== ownerId))
        throw new NotFoundException('run not found');
      return fn(tx, run);
    });
  }

  private async event(
    tx: Tx,
    runId: string,
    type: StrategyEventType,
    payload: Record<string, unknown>,
    explanation: string,
  ) {
    await tx
      .insert(strategyEvents)
      .values({ runId, type, payload, explanation });
  }
}

const bump = (run: RunRow) => ({
  revision: run.revision + 1,
  updatedAt: sql`now()`,
});

const pick = <T>(o: Record<string, T>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, o[k]]));

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');
