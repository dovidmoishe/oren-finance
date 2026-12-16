import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, isNull, max } from 'drizzle-orm';
import type {
  GateReport,
  RulesCard,
  StrategyAuthorKind,
  VersionAuthoring,
} from '../../types/strategies';
import { transition } from '../common/state/transition';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { strategies, strategyVersions } from '../database/schema';
import { BUILTINS } from './builtin';
import { type Params, resolveParams, StrategyError } from './contract';
import { rulesCard, storedGateReport } from './report';
import type { StrategySandbox } from './sandbox';
import { StrategySecrets } from './secrets';
import { listLatestStrategies } from './strategy-list.repository';
import {
  sha256,
  StrategyVersionSecrets,
  type SealedVersion,
} from './strategy-version-secrets';
import { versionStates } from './version-states';

export { sha256 };
export const STRATEGY_SANDBOX = Symbol('STRATEGY_SANDBOX');

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type VersionRow = typeof strategyVersions.$inferSelect;
/**
 * Strategies and their immutable versions in Postgres (app memory; the chain
 * stays the ledger): code, params schema, gate reports and the rules card.
 */
@Injectable()
export class StrategyVersionStore {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(STRATEGY_SANDBOX) private readonly sandbox: StrategySandbox,
    secrets: StrategySecrets,
  ) {
    this.fields = new StrategyVersionSecrets(secrets);
  }
  private readonly fields: StrategyVersionSecrets;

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
          sealed: null,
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
    // Sealed before the transaction: sealing may create the owner's key.
    const { id, thesis, sealed } = await this.fields.sealStrategy(input);
    return this.db.transaction(async (tx) => {
      const [s] = await tx
        .insert(strategies)
        .values({
          id,
          authorKind: input.authorKind,
          ownerId: input.ownerId,
          name: input.name.trim().slice(0, 120),
          summary: input.summary.trim().slice(0, 600),
          thesis,
        })
        .returning();
      return this.insertVersion(tx, s.id, input.source, {
        changelog: 'First version.',
        authoring: input.authoring,
        sealed,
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
    const sealed = await this.fields.sealVersion(
      ownerId,
      input.source,
      input.authoring,
    );
    return this.db.transaction(async (tx) => {
      const [s] = await tx
        .select()
        .from(strategies)
        .where(eq(strategies.id, strategyId))
        .for('update');
      if (!s) throw new NotFoundException('strategy not found');
      if (s.ownerId !== ownerId)
        throw new ForbiddenException('not your strategy');
      return this.insertVersion(tx, s.id, input.source, { ...input, sealed });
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
    const unreported = isNull(strategyVersions.gateReport);
    const out =
      report.passed && v.status === 'draft'
        ? await transition(this.db, {
            table: strategyVersions,
            machine: versionStates,
            idColumn: strategyVersions.id,
            stateColumn: strategyVersions.status,
            stateKey: 'status',
            id: versionId,
            to: 'gated',
            from: ['draft'],
            set: { gateReport: report },
            where: [unreported],
          })
        : (
            await this.db
              .update(strategyVersions)
              .set({ gateReport: report })
              .where(and(eq(strategyVersions.id, versionId), unreported))
              .returning()
          )[0];
    if (!out) throw new ConflictException('already gated');
    return this.fields.reveal(out, await this.ownerOf(out.strategyId));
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

  /**
   * A version `ownerId` may use: Oren's built-ins, public strategies and the
   * owner's own. Anything else reads as not found, as in `card`.
   */
  async getVersionFor(versionId: string, ownerId: string) {
    const [row] = await this.db
      .select({ version: strategyVersions, strategy: strategies })
      .from(strategyVersions)
      .innerJoin(strategies, eq(strategies.id, strategyVersions.strategyId))
      .where(eq(strategyVersions.id, versionId));
    if (
      !row ||
      (row.strategy.ownerId !== null &&
        row.strategy.ownerId !== ownerId &&
        row.strategy.visibility !== 'public')
    )
      throw new NotFoundException('version not found');
    // Sharing executable rules never publishes the owner's authoring transcript.
    if (row.strategy.ownerId !== null && row.strategy.ownerId !== ownerId)
      return this.fields.reveal(
        { ...row.version, authoring: null },
        row.strategy.ownerId,
      );
    return this.fields.reveal(row.version, row.strategy.ownerId);
  }

  /** A version with its code and thesis opened. Callers check access first. */
  async getVersion(versionId: string) {
    const [row] = await this.db
      .select({ version: strategyVersions, ownerId: strategies.ownerId })
      .from(strategyVersions)
      .innerJoin(strategies, eq(strategies.id, strategyVersions.strategyId))
      .where(eq(strategyVersions.id, versionId));
    if (!row) throw new NotFoundException('version not found');
    return this.fields.reveal(row.version, row.ownerId);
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
    return listLatestStrategies(this.db, this.fields, ownerId);
  }

  /** A version as the user sees it: its card, its code and what it runs on. */
  async versionView(versionId: string, ownerId: string) {
    const card = await this.card(versionId, ownerId);
    const v = await this.getVersionFor(versionId, ownerId);
    return {
      id: v.id,
      version: v.version,
      status: v.status,
      source: v.source,
      paramsSchema: v.paramsSchema,
      card,
      defaultAssets: v.gateReport?.assets ?? [],
      report: v.gateReport && storedGateReport(v.gateReport),
    };
  }

  private compile(source: string) {
    try {
      return this.sandbox.load(source);
    } catch (e) {
      if (e instanceof StrategyError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  /** Param values checked against the version's schema; a 400 when out of bounds. */
  resolveParams(v: VersionRow, given: Params, assets: string[]) {
    try {
      return resolveParams(v.paramsSchema, given, assets);
    } catch (e) {
      if (e instanceof StrategyError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  private async ownerOf(strategyId: string): Promise<string | null> {
    const [s] = await this.db
      .select({ ownerId: strategies.ownerId })
      .from(strategies)
      .where(eq(strategies.id, strategyId));
    if (!s) throw new NotFoundException('strategy not found');
    return s.ownerId;
  }

  /**
   * Inserts a version. Dedupe and hashing use the plaintext `source`; the row
   * stores `sealed` when the strategy has an owner. Returns the version open.
   */
  private async insertVersion(
    tx: Tx,
    strategyId: string,
    source: string,
    input: {
      changelog: string;
      authoring: VersionAuthoring;
      sealed: SealedVersion | null;
    },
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
        id: input.sealed?.id,
        version: (latest ?? 0) + 1,
        source: input.sealed?.source ?? source,
        sha256: loaded.hash,
        paramsSchema: loaded.schema,
        changelog: input.changelog.slice(0, 2000),
        authoring: input.sealed?.authoring ?? input.authoring,
      })
      .returning();
    return { ...v, source, authoring: input.authoring };
  }
}
