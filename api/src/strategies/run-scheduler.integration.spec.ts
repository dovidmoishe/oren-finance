import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import { DEVELOPMENT_STRATEGY_KEYS } from '../config/env/strategy-secrets.env';
import * as schema from '../database/schema';
import { strategyRunJobs } from '../database/strategy-jobs.schema';
import { StrategyRunner } from './runner';
import {
  INDEX_REF,
  QuoteUnavailableError,
  type StrategyMarket,
} from './strategy-market';
import { LeaseLostError } from './run-jobs';
import { StrategyRunJobStore } from './run-jobs.store';
import { StrategyRunScheduler } from './run-scheduler';
import { StrategySandbox } from './sandbox';
import { parseKeyring } from './secrets/envelope';
import { StrategyOwnerKeyRepository } from './secrets/owner-keys.repository';
import { StrategySecrets } from './secrets/strategy-secrets.service';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import { StrategyVersionStore } from './strategy-versions.store';

jest.setTimeout(60000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const MINT = 'QQQxMint';
const MIN = 60_000;
// Fixed market session. Each run is explicitly made due at T.
const T = new Date('2027-01-05T15:00:00Z');
const at = (minutes: number) => new Date(+T + minutes * MIN);

/** One price per asset; quotes at that price less a 0.3% half-spread. */
class FakeMarket implements StrategyMarket {
  /** Quotes fail, as on a Jupiter 429. */
  quotesDown = false;
  /** The session check throws, standing in for a bug in the step. */
  broken = false;
  series: Record<string, number[]> = {};
  regular() {
    if (this.broken) throw new TypeError('step bug');
    return true;
  }
  closes(ref: { assetId: string }) {
    return Promise.resolve(this.series[ref.assetId] ?? []);
  }
  quote(mint: string, side: 'buy' | 'sell', amountRaw: bigint) {
    if (this.quotesDown)
      return Promise.reject(new QuoteUnavailableError('RateLimited', mint));
    const p = this.series.qqq.at(-1)!;
    const keep = 0.997;
    const out =
      side === 'buy'
        ? Math.floor((Number(amountRaw) / 1e6 / p) * keep * 1e8)
        : Math.floor((Number(amountRaw) / 1e8) * p * keep * 1e6);
    return Promise.resolve({
      inputMint: side === 'buy' ? 'USDC' : mint,
      outputMint: side === 'buy' ? mint : 'USDC',
      input: amountRaw.toString(),
      quotedOutput: String(out),
      minimumOutput: String(out),
      slot: null,
    });
  }
}

const rising = (n: number, from = 400) =>
  Array.from({ length: n }, (_, i) => from + i * 0.5);

(url ? describe : describe.skip)(
  'durable scheduling of strategy paper runs on isolated PostgreSQL',
  () => {
    let admin: ReturnType<typeof postgres>;
    let client: ReturnType<typeof postgres>;
    let db: ReturnType<typeof drizzle<typeof schema>>;
    let sandbox: StrategySandbox;
    let store: StrategyRunStore;
    let versions: StrategyVersionStore;
    let jobs: StrategyRunJobStore;
    let market: FakeMarket;
    let runner: StrategyRunner;
    const namespace = 'strategy_jobs_' + randomUUID().replaceAll('-', '');
    const worker = () => new StrategyRunScheduler(jobs, runner);

    beforeAll(async () => {
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
        throw new Error('Use a disposable local database');
      admin = postgres(url!, { onnotice: () => {} });
      await admin.unsafe('create schema ' + namespace);
      client = postgres(url!, {
        connection: { search_path: namespace },
        onnotice: () => {},
        // Two workers claiming at once need two connections.
        max: 4,
      });
      for (const file of [
        '0043_strategy_templates',
        '0057_agent_names',
        '0064_strategy_run_jobs',
      ])
        await client.unsafe(
          readFileSync(
            resolve(__dirname, `../../lib/db/migrations/${file}.sql`),
            'utf8',
          ).replaceAll('--> statement-breakpoint', ''),
        );
      sandbox = await StrategySandbox.create();
      db = drizzle(client, { schema });
      // Built-ins are public and stored as plaintext: no owner keys are read.
      const secrets = new StrategySecrets(new StrategyOwnerKeyRepository(db), {
        STRATEGY_KEYRING: parseKeyring(DEVELOPMENT_STRATEGY_KEYS, undefined),
        STRATEGY_SECRETS_REQUIRE_SEALED: false,
      });
      versions = new StrategyVersionStore(db, sandbox, secrets);
      store = new StrategyRunStore(db, versions);
      jobs = new StrategyRunJobStore(db);
      market = new FakeMarket();
      runner = new StrategyRunner(
        new StrategyStepStore(db),
        versions,
        sandbox,
        market,
      );
    });

    beforeEach(async () => {
      await client`truncate strategy_runs cascade`;
      market.quotesDown = false;
      market.broken = false;
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
    });

    afterAll(async () => {
      sandbox?.dispose();
      await client?.end();
      await admin?.unsafe(`drop schema ${namespace} cascade`);
      await admin?.end();
    });

    async function start() {
      const v = await versions.ensureBuiltin('market-switch');
      if (v.status === 'draft')
        await versions.recordGates(v.id, {
          hash: v.sha256,
          passed: true,
          gates: [],
          warnings: [],
        } as unknown as GateReport);
      const run = await store.startRun({
        ownerId: 'alice',
        versionId: v.id,
        mode: 'paper',
        assets: ['QQQ'],
        params: { check: 'daily' },
        refs: { QQQ: { assetId: 'qqq', mint: MINT, decimals: 8 } },
      });
      await db
        .update(schema.strategyRuns)
        .set({ nextAt: T })
        .where(eq(schema.strategyRuns.id, run.id));
      return run.id;
    }
    const types = async (id: string) =>
      (await store.events(id, 'alice')).reverse().map((e) => e.type);
    const jobsOf = (id: string) =>
      db.select().from(strategyRunJobs).where(eq(strategyRunJobs.runId, id));

    it('steps a run once per window when two workers tick together, and ignores a redelivered enqueue', async () => {
      const id = await start();
      await Promise.all([worker().tick(T), worker().tick(T)]);

      expect(await types(id)).toEqual(['created', 'decision', 'fill']);
      const run = await store.getRun(id, 'alice');
      expect(run.book!.costs).toHaveLength(1);
      expect(await jobs.schedule(id, 'alice')).toMatchObject({
        status: 'done',
        outcome: 'stepped',
        attempts: 1,
        missingData: [],
      });

      // Redelivery: the run is due again inside the same window.
      await db
        .update(schema.strategyRuns)
        .set({ nextAt: T })
        .where(eq(schema.strategyRuns.id, id));
      expect(await jobs.enqueueDue(at(5))).toBe(0);
      await worker().tick(at(5));
      expect(await types(id)).toEqual(['created', 'decision', 'fill']);
      expect(await jobsOf(id)).toHaveLength(1);
      // Another owner cannot read the schedule.
      await expect(jobs.schedule(id, 'mallory')).rejects.toThrow(
        'run not found',
      );
    });

    it('releases a paused step immediately without a retry', async () => {
      const id = await start();
      const step = runner.step.bind(runner);
      jest.spyOn(runner, 'step').mockImplementationOnce(async (...args) => {
        await store.hold(id, 'user', 'pause', 'alice');
        return step(...args);
      });
      await worker().tick(T);
      expect(await jobs.schedule(id, 'alice')).toMatchObject({
        status: 'superseded',
        outcome: 'held',
        attempts: 1,
        nextEligibleWindow: at(15),
      });
      expect(await types(id)).toEqual(['created', 'hold']);
    });

    it('does not reserve the next run while the first is waiting for quotes', async () => {
      await start();
      await start();
      const step = runner.step.bind(runner);
      let waiting = 0;
      jest.spyOn(runner, 'step').mockImplementationOnce(async (...args) => {
        waiting = (
          await db
            .select()
            .from(strategyRunJobs)
            .where(eq(strategyRunJobs.status, 'queued'))
        ).length;
        return step(...args);
      });
      await worker().tick(T);
      expect(waiting).toBe(1);
    });

    it('rejects a valid lease on the wrong run and refuses stale writes after a pause', async () => {
      const first = await start();
      const other = await start();
      await jobs.enqueueDue(T);
      const claims = await jobs.claim('worker', T);
      const a = claims.find((c) => c.run.id === first);
      const b = claims.find((c) => c.run.id === other);
      if (!a || !b) throw new Error('expected both runs to be claimed');
      await expect(runner.step(b.run, T, a.lease)).rejects.toBeInstanceOf(
        LeaseLostError,
      );
      await store.hold(first, 'user', 'pause', 'alice');
      await expect(runner.step(a.run, T, a.lease)).rejects.toBeInstanceOf(
        LeaseLostError,
      );
      expect(await types(other)).toEqual(['created']);
      expect(await types(first)).toEqual(['created', 'hold']);
      await store.endRun(first, 'alice');
      await store.endRun(other, 'alice');
    });

    it('replaces a worker that died mid-step and refuses its late writes', async () => {
      const id = await start();
      await jobs.enqueueDue(T);
      // Worker A records its decision, then dies before saving its trades.
      const [a] = await jobs.claim('worker-a', T);
      class DiesBeforeSaving extends StrategyStepStore {
        override saveStep(): never {
          throw new Error('process killed');
        }
      }
      const dying = new StrategyRunner(
        new DiesBeforeSaving(db),
        versions,
        sandbox,
        market,
      );
      await expect(dying.step(a.run, T, a.lease)).rejects.toThrow(
        'process killed',
      );
      expect(await types(id)).toEqual(['created', 'decision']);

      // Before the lease runs out nobody else takes the job.
      expect(await jobs.claim('worker-b', at(10))).toEqual([]);
      // After it, worker B reclaims it.
      const [b] = await jobs.claim('worker-b', at(16));
      expect(b.lease.jobId).toBe(a.lease.jobId);

      // Worker A wakes up while B holds the job: every write is refused.
      await expect(runner.step(a.run, T, a.lease)).rejects.toBeInstanceOf(
        LeaseLostError,
      );
      expect(await types(id)).toEqual(['created', 'decision']);

      // B trades to the decision A recorded, without deciding again.
      await runner.step(b.run, at(16), b.lease);
      expect(await types(id)).toEqual(['created', 'decision', 'fill']);
      const [job] = await jobsOf(id);
      expect(job).toMatchObject({ status: 'done', attempts: 2 });
      expect(job.checkpoint.decisionAt).toBe(T.toISOString());
      // A late write after B finished is refused too.
      await expect(runner.step(a.run, T, a.lease)).rejects.toBeInstanceOf(
        LeaseLostError,
      );
      const run = await store.getRun(id, 'alice');
      expect(run.book!.costs).toHaveLength(1);
      const decisions = await db
        .select()
        .from(schema.strategyDecisions)
        .where(eq(schema.strategyDecisions.runId, id));
      expect(decisions).toHaveLength(1);
    });

    it('retries a failing step with a backoff, then fails it and pauses the run until resumed', async () => {
      const id = await start();
      market.broken = true;
      await worker().tick(T);
      expect(await jobs.schedule(id, 'alice')).toMatchObject({
        status: 'queued',
        attempts: 1,
        retryAt: at(5),
        error: 'TypeError',
      });
      // Not before the backoff.
      await worker().tick(at(4));
      expect((await jobsOf(id))[0].attempts).toBe(1);
      await worker().tick(at(5));
      await worker().tick(at(20));
      const failed = await jobs.schedule(id, 'alice');
      expect(failed).toMatchObject({
        status: 'failed',
        outcome: 'retries_exhausted',
        attempts: 3,
        error: 'TypeError',
      });
      const run = await store.getRun(id, 'alice');
      expect(run.status).toBe('held');
      expect(run.holdReasons).toEqual([
        'Paused: the 15:00 UTC step failed 3 times',
      ]);

      // Paused: later ticks queue nothing, so the failure stays visible.
      market.broken = false;
      await worker().tick(at(120));
      expect(await jobsOf(id)).toHaveLength(1);

      // The user resumes; the next tick steps it under a new job.
      await store.lift(id, 'user', 'user', 'alice');
      await worker().tick(at(125));
      expect(await jobs.schedule(id, 'alice')).toMatchObject({
        status: 'done',
        outcome: 'stepped',
      });
      expect((await types(id)).filter((t) => t === 'fill')).toHaveLength(1);
    });

    it('waits out a quote outage longer than the retries, without pausing the run', async () => {
      // Catches a quote outage going through the job's retries: on the third
      // failure the run would be paused until the user resumed it by hand.
      const id = await start();
      await worker().tick(T);
      // Holding QQQ, each hourly mark needs a quote.
      market.quotesDown = true;
      for (const m of [60, 75, 90, 105]) {
        await worker().tick(at(m));
        expect(await jobs.schedule(id, 'alice')).toMatchObject({
          status: 'done',
          outcome: 'missing_data',
          attempts: 1,
          missingData: ['QQQ'],
        });
      }
      let run = await store.getRun(id, 'alice');
      expect(run.holdReasons).toEqual([
        'Waiting for fresh prices: quotes unavailable since 16:00 UTC',
      ]);
      expect(await jobsOf(id)).toHaveLength(5);

      // Quotes come back: the next window marks the book with no one acting.
      market.quotesDown = false;
      await worker().tick(at(120));
      run = await store.getRun(id, 'alice');
      expect(run.status).toBe('running');
      expect(run.book!.lastMarkAt).toBe(at(120).toISOString());
      expect(await types(id)).toEqual([
        'created',
        'decision',
        'fill',
        'hold',
        'release',
      ]);
    });

    it('steps the next run when the job at the head of the queue is set aside', async () => {
      // Catches a tick that stops at the first claim that comes back empty:
      // one stale job would hold up every run queued behind it.
      const stale = await start();
      const due = await start();
      await jobs.enqueueDue(T);
      await db
        .update(strategyRunJobs)
        .set({ availableAt: at(-1) })
        .where(eq(strategyRunJobs.runId, stale));
      await store.setParams(stale, 'alice', { check: 'monthly' });
      await worker().tick(T);
      expect(await jobs.schedule(stale, 'alice')).toMatchObject({
        status: 'superseded',
        outcome: 'rules_changed',
      });
      expect(await types(due)).toEqual(['created', 'decision', 'fill']);
    });

    it.each(['expired', 'threw'])(
      'keeps revised rules running when the obsolete last attempt %s',
      async (path) => {
        const id = await start();
        await jobs.enqueueDue(T);
        await jobs.claim('first', T);
        await jobs.claim('second', at(16));
        const [last] = await jobs.claim('last', at(32));
        await store.setParams(id, 'alice', { check: 'monthly' });
        if (path === 'expired') await jobs.claim('replacement', at(48));
        else await jobs.retry(last.lease, 'Error', at(33));
        expect(await jobs.schedule(id, 'alice')).toMatchObject({
          status: 'superseded',
          outcome: 'rules_changed',
        });
        expect((await store.getRun(id, 'alice')).status).toBe('running');
      },
    );

    it('fails a job whose worker vanished on its last attempt', async () => {
      const id = await start();
      await jobs.enqueueDue(T);
      // Three workers each claim and vanish.
      for (const m of [0, 16, 32]) await jobs.claim(`w${m}`, at(m));
      expect(await jobs.claim('w48', at(48))).toEqual([]);
      expect(await jobs.schedule(id, 'alice')).toMatchObject({
        status: 'failed',
        attempts: 3,
        error: 'LeaseExpired',
      });
      expect((await store.getRun(id, 'alice')).status).toBe('held');
    });

    it('sets aside a queued job when the rules change or the run ends', async () => {
      const id = await start();
      await jobs.enqueueDue(T);
      await store.setParams(id, 'alice', { check: 'monthly' });
      expect(await jobs.claim('w', T)).toEqual([]);
      expect(await jobs.schedule(id, 'alice')).toMatchObject({
        status: 'superseded',
        outcome: 'rules_changed',
      });
      // Requeued under the new params revision in the same window.
      await worker().tick(at(1));
      const rows = await jobsOf(id);
      expect(rows.map((j) => [j.paramsRevision, j.status]).sort()).toEqual([
        [1, 'superseded'],
        [2, 'done'],
      ]);

      const ended = await start();
      await jobs.enqueueDue(T);
      await store.endRun(ended, 'alice');
      expect(await jobs.claim('w', T)).toEqual([]);
      expect(await jobs.schedule(ended, 'alice')).toMatchObject({
        status: 'superseded',
        outcome: 'ended',
      });
      expect(await types(ended)).toEqual(['created', 'ended']);
    });

    it('flags which prices were missing and steps again in a later window', async () => {
      const id = await start();
      delete market.series[INDEX_REF.assetId];
      await worker().tick(T);
      expect(await jobs.schedule(id, 'alice')).toMatchObject({
        status: 'done',
        outcome: 'missing_data',
        missingData: [INDEX_REF.assetId],
      });
      expect((await store.getRun(id, 'alice')).holdReasons).toEqual([
        'Waiting for fresh prices: prices unavailable since 15:00 UTC',
      ]);
      expect(await types(id)).not.toContain('decision');

      market.series[INDEX_REF.assetId] = rising(300);
      await worker().tick(at(15));
      expect(await types(id)).toEqual([
        'created',
        'hold',
        'release',
        'decision',
        'fill',
      ]);
    });
  },
);
