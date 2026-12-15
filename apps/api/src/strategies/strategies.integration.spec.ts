import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import * as schema from '../database/schema';
import { MARKET_SWITCH } from './builtin';
import { StrategySandbox } from './sandbox';
import { MAX_ACTIVE_RUNS, StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';
import { RETIRED_KEY_GRACE_MS } from './secrets/strategy-secrets.service';

jest.setTimeout(30000);
const REFS = { QQQ: { assetId: 'invesco-qqq', mint: 'QQQx' } };
const url = process.env.PAPER_TEST_DATABASE_URL;

const passing = (hash: string, passed = true) =>
  ({ hash, passed, gates: [], warnings: [] }) as unknown as GateReport;

const ctx = {
  at: 0,
  closes: { QQQ: [1, 2, 3] },
  indexCloses: [1, 2, 3],
  breadthPct: null,
};
const decision = (on: boolean, state: Record<string, unknown> | null) => ({
  targets: (on ? { QQQ: 1 } : {}) as Record<string, number>,
  checks: [
    {
      id: 'index_above_average',
      label: 'QQQ above its 200-day average',
      value: 650.99,
      threshold: 682.56,
      pass: on,
    },
  ],
  state,
});

(url ? describe : describe.skip)(
  'strategy store on isolated PostgreSQL',
  () => {
    let admin: ReturnType<typeof postgres>;
    let client: ReturnType<typeof postgres>;
    let sandbox: StrategySandbox;
    let store: StrategyRunStore;
    let steps: StrategyStepStore;
    let versions: StrategyVersionStore;
    const namespace = 'strategy_test_' + randomUUID().replaceAll('-', '');

    beforeAll(async () => {
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
        throw new Error('Use a disposable local database');
      admin = postgres(url!, { onnotice: () => {} });
      await admin.unsafe('create schema ' + namespace);
      client = postgres(url!, {
        connection: { search_path: namespace },
        onnotice: () => {},
      });
      await client.unsafe(
        readFileSync(
          resolve(
            __dirname,
            '../../lib/db/migrations/0043_strategy_templates.sql',
          ),
          'utf8',
        ).replaceAll('--> statement-breakpoint', ''),
      );
      // The run list counts open findings (0055) and shows agent names (0057).
      for (const file of ['0055_strategy_watch', '0057_agent_names'])
        await client.unsafe(
          readFileSync(
            resolve(__dirname, `../../lib/db/migrations/${file}.sql`),
            'utf8',
          ).replaceAll('--> statement-breakpoint', ''),
        );
      sandbox = await StrategySandbox.create();
      const db = drizzle(client, { schema });
      versions = new StrategyVersionStore(
        db,
        sandbox,
        await testStrategySecrets(db),
      );
      store = new StrategyRunStore(db, versions);
      steps = new StrategyStepStore(db);
    });

    afterAll(async () => {
      sandbox?.dispose();
      await client?.end();
      await admin?.unsafe(`drop schema ${namespace} cascade`);
      await admin?.end();
    });

    it('creates a built-in once and keeps versions immutable', async () => {
      const v = await versions.ensureBuiltin('market-switch');
      expect(await versions.ensureBuiltin('market-switch')).toMatchObject({
        id: v.id,
        version: 1,
      });
      expect(v.sha256).toBe(sandbox.load(MARKET_SWITCH).hash);
      expect(v.paramsSchema.average_days).toMatchObject({ min: 20, max: 250 });
      await expect(
        client`update strategy_versions set source = 'x' where id = ${v.id}`,
      ).rejects.toThrow(/immutable/);
      await expect(
        versions.recordGates(v.id, passing('0'.repeat(64))),
      ).rejects.toThrow(/different code/);
      const gated = await versions.recordGates(v.id, passing(v.sha256));
      expect(gated.status).toBe('gated');
      await expect(
        versions.recordGates(v.id, passing(v.sha256)),
      ).rejects.toThrow(/already gated/);
      await expect(
        client`update strategy_versions set gate_report = '{}'::jsonb where id = ${v.id}`,
      ).rejects.toThrow(/first gate report/);
    });

    it('rejects another version’s valid ciphertext and honors key changes made by a second process', async () => {
      const db = drizzle(client, { schema });
      const writer = await testStrategySecrets(db);
      const operator = await testStrategySecrets(db);
      const owner = 'rotation-fixture';
      const field = 'strategy_version.source';
      const first = await writer.seal(owner, field, 'one', 'test-row');
      await operator.rotateOwnerKey(owner);
      const second = await writer.seal(owner, field, 'two', 'test-row');
      // A retired key outlives its retirement by the grace period.
      expect(await operator.destroyRetiredVersion(owner, 1)).toBe(false);
      expect(
        await operator.destroyRetiredVersion(
          owner,
          1,
          new Date(Date.now() + RETIRED_KEY_GRACE_MS + 60_000),
        ),
      ).toBe(true);
      await expect(
        writer.open(owner, field, first, 'test-row'),
      ).rejects.toMatchObject({
        reason: 'owner_key_missing',
      });
      expect(await writer.open(owner, field, second, 'test-row')).toBe('two');
      const version = await versions.createStrategy({
        ownerId: owner,
        authorKind: 'user',
        name: 'test',
        summary: '',
        thesis: null,
        source: MARKET_SWITCH,
        authoring: { model: 'test', attempts: 1, thesis: null },
      });
      const wrong = await writer.seal(owner, field, 'two', version.id);
      await client`update strategy_versions set source=${wrong} where id=${version.id}`;
      await expect(
        versions.getVersionFor(version.id, owner),
      ).rejects.toMatchObject({ reason: 'authentication_failed' });
      await operator.destroyOwnerKeys(owner);
      await expect(
        writer.open(owner, field, second, 'test-row'),
      ).rejects.toMatchObject({
        reason: 'owner_key_missing',
      });
    });

    it('numbers versions, refuses the same code twice and keeps others out', async () => {
      const v1 = await versions.createStrategy({
        ownerId: 'alice',
        authorKind: 'agent',
        name: 'Trend hold',
        summary: 'Holds QQQ above its average.',
        thesis: 'Hold QQQ in uptrends',
        source: MARKET_SWITCH,
        authoring: {
          model: 'test/model',
          attempts: 2,
          thesis: 'Hold QQQ in uptrends',
        },
      });
      expect(v1.version).toBe(1);
      await expect(
        versions.addVersion('alice', v1.strategyId, {
          source: MARKET_SWITCH,
          changelog: '',
          authoring: v1.authoring!,
        }),
      ).rejects.toThrow(/same code as version 1/);
      const v2 = await versions.addVersion('alice', v1.strategyId, {
        source: MARKET_SWITCH + '\n// v2\n',
        changelog: 'Comment only.',
        authoring: v1.authoring!,
      });
      expect(v2.version).toBe(2);
      await expect(
        versions.addVersion('bob', v1.strategyId, {
          source: MARKET_SWITCH + '//b',
          changelog: '',
          authoring: v1.authoring!,
        }),
      ).rejects.toThrow(/not your strategy/);
      await expect(
        versions.createStrategy({
          ...v1,
          ownerId: 'alice',
          authorKind: 'user',
          name: 'x',
          summary: '',
          thesis: null,
          source: 'nope(',
          authoring: v1.authoring!,
        }),
      ).rejects.toThrow(/strategy.js: unexpected token/);
    });

    it('lists built-ins with the user’s own strategies and runs, and ends a run', async () => {
      const builtin = await versions.publishBuiltin('market-switch');
      expect(builtin.status).not.toBe('draft');
      const list = await versions.listStrategies('dana');
      expect(list.find((s) => s.slug === 'market-switch')).toMatchObject({
        name: 'Market switch',
        authorKind: 'oren',
        defaultAssets: ['QQQ'],
      });
      expect(list.every((s) => s.authorKind === 'oren')).toBe(true);
      const view = await versions.versionView(builtin.id, 'dana');
      expect(view.source).toContain('function evaluate');
      expect(view.card.name).toBe('Market switch');
      const run = await store.startRun({
        ownerId: 'dana',
        versionId: builtin.id,
        mode: 'paper',
        assets: ['QQQ'],
        refs: REFS,
      });
      expect(await store.listRuns('dana')).toMatchObject([
        {
          id: run.id,
          name: 'Market switch',
          status: 'running',
          valueUsd: 10_000,
          startingUsd: 10_000,
        },
      ]);
      expect(await store.listRuns('erin')).toEqual([]);
      await store.endRun(run.id, 'dana');
      expect((await store.getRun(run.id, 'dana')).status).toBe('ended');
      // No next step: the scheduler never queues an ended run.
      expect((await store.getRun(run.id, 'dana')).nextAt).toBeNull();
    });

    it('saves an agent-written strategy as a gated version with its declared changes', async () => {
      const source = MARKET_SWITCH + '\n// agent\n';
      const hash = createHash('sha256').update(source).digest('hex');
      const report = {
        ...passing(hash),
        assets: ['QQQ'],
        variantsTried: 2,
        defaults: { average_days: 200, check: 'monthly' },
        periods: [],
        latest: {
          at: '2026-11-27T21:00:00Z',
          targets: {},
          checks: decision(false, null).checks,
        },
      } as unknown as GateReport;
      const input = {
        ownerId: 'carol',
        thesis: 'Hold QQQ in uptrends, check daily',
        name: 'Trend hold',
        summary: 'Holds QQQ above its average.',
        source,
        report,
        changes: ['You asked to check daily; it checks monthly to trade less.'],
        model: 'cencori/claude-opus-5-5',
        agentRunId: 'run-1',
        promptVersion: 'author-agent-v2',
      };
      await expect(
        versions.saveAuthored({
          ...input,
          report: { ...report, passed: false },
        }),
      ).rejects.toThrow(/only code that passed/);
      await expect(
        versions.saveAuthored({ ...input, source: source + ' ' }),
      ).rejects.toThrow(/different code/);

      const { version, card } = await versions.saveAuthored(input);
      expect(version.status).toBe('gated');
      expect(version.authoring).toMatchObject({
        model: 'cencori/claude-opus-5-5',
        attempts: 2,
        agentRunId: 'run-1',
        changes: input.changes,
      });
      expect(card).toMatchObject({
        name: 'Trend hold',
        changesFromThesis: input.changes,
        checks: ['QQQ above its 200-day average'],
      });
      expect(card.params.map((p) => p.name)).toContain('average_days');
      await expect(versions.card(version.id, 'mallory')).rejects.toThrow(
        /not found/,
      );
      const run = await store.startRun({
        ownerId: 'carol',
        versionId: version.id,
        mode: 'paper',
        refs: REFS,
        assets: ['QQQ'],
      });
      expect(run.versionId).toBe(version.id);
      // Another user can neither read nor run carol's private strategy.
      await expect(
        store.startRun({
          ownerId: 'mallory',
          versionId: version.id,
          mode: 'paper',
          refs: REFS,
          assets: ['QQQ'],
        }),
      ).rejects.toThrow(/not found/);
      // The cheap pre-check refuses too, before any provider work.
      await expect(
        store.assertCanStart('mallory', version.id, 'paper'),
      ).rejects.toThrow(/not found/);
      await expect(
        store.assertCanStart('carol', version.id, 'paper'),
      ).resolves.toMatchObject({ id: version.id });
    });

    it('caps how many paper runs one user can have going at once', async () => {
      const builtin = await versions.publishBuiltin('market-switch');
      const start = () =>
        store.startRun({
          ownerId: 'erin',
          versionId: builtin.id,
          mode: 'paper',
          refs: REFS,
          assets: ['QQQ'],
        });
      // Concurrent starts still stop at the cap.
      const results = await Promise.allSettled(
        Array.from({ length: MAX_ACTIVE_RUNS + 3 }, start),
      );
      const started = results.flatMap((r) =>
        r.status === 'fulfilled' ? [r.value] : [],
      );
      expect(started).toHaveLength(MAX_ACTIVE_RUNS);
      await expect(start()).rejects.toThrow(
        /End a run before starting another/,
      );
      await expect(
        store.assertCanStart('erin', builtin.id, 'paper'),
      ).rejects.toThrow(/End a run before starting another/);
      await store.endRun(started[0].id, 'erin');
      await expect(start()).resolves.toMatchObject({ ownerId: 'erin' });
    });

    it('runs only gated versions, inside the param bounds, with holds lifted only their own way', async () => {
      const draft = await versions.createStrategy({
        ownerId: 'alice',
        authorKind: 'agent',
        name: 'Switch',
        summary: '',
        thesis: null,
        source: MARKET_SWITCH + '\n// run test\n',
        authoring: { model: null, attempts: 1, thesis: null },
      });
      await expect(
        store.startRun({
          ownerId: 'alice',
          versionId: draft.id,
          mode: 'paper',
          refs: REFS,
          assets: ['QQQ'],
        }),
      ).rejects.toThrow(/a draft version cannot start a paper run/);
      await versions.recordGates(draft.id, passing(draft.sha256));
      await expect(
        store.startRun({
          ownerId: 'alice',
          versionId: draft.id,
          mode: 'live',
          assets: ['QQQ'],
          wallet: 'w',
        }),
      ).rejects.toThrow(/a gated version cannot start a live run/);
      await expect(
        store.startRun({
          ownerId: 'alice',
          versionId: draft.id,
          mode: 'paper',
          refs: REFS,
          assets: ['QQQ'],
          params: { average_days: 400 },
        }),
      ).rejects.toThrow(/between 20 and 250/);

      const run = await store.startRun({
        ownerId: 'alice',
        versionId: draft.id,
        mode: 'paper',
        refs: REFS,
        assets: ['qqq'],
      });
      expect(run).toMatchObject({
        assets: ['QQQ'],
        params: { average_days: 200, check: 'monthly' },
      });
      await expect(store.getRun(run.id, 'bob')).rejects.toThrow(/not found/);

      const changed = await store.setParams(run.id, 'alice', {
        average_days: 150,
      });
      expect(changed.paramsRevision).toBe(2);
      await expect(
        store.setParams(run.id, 'alice', { leverage: 3 }),
      ).rejects.toThrow(/unknown param leverage/);

      await store.hold(
        run.id,
        'limit',
        'down 21% from its peak, over the 20% limit',
      );
      await store.hold(run.id, 'user', 'paused by you', 'alice');
      await expect(
        store.lift(run.id, 'limit', 'user', 'alice'),
      ).rejects.toThrow(/new limits the user approves/);
      await store.lift(run.id, 'user', 'user', 'alice');
      const held = await store.getRun(run.id, 'alice');
      expect(held.status).toBe('held');
      expect(held.holdReasons).toEqual([
        'Stopped at a limit: down 21% from its peak, over the 20% limit',
      ]);
      const at = new Date('2026-12-02T15:00:00Z');
      await expect(
        steps.recordDecision(run.id, {
          at,
          ctx,
          stateIn: null,
          decision: decision(false, { month: '2026-12' }),
          paramsRevision: 2,
        }),
      ).rejects.toThrow(/the run is held/);
      await store.lift(run.id, 'limit', 'new_limits');

      await expect(
        steps.recordDecision(run.id, {
          at,
          ctx,
          stateIn: null,
          decision: decision(false, null),
          paramsRevision: 1,
        }),
      ).rejects.toThrow(/params changed/);
      await steps.recordDecision(run.id, {
        at,
        ctx,
        stateIn: null,
        decision: decision(false, { month: '2026-12' }),
        paramsRevision: 2,
      });
      await expect(
        steps.recordDecision(run.id, {
          at: new Date(+at + 86400000),
          ctx,
          stateIn: null,
          decision: decision(true, null),
          paramsRevision: 2,
        }),
      ).rejects.toThrow(/stale state/);
      const after = await store.getRun(run.id, 'alice');
      expect(after).toMatchObject({
        status: 'running',
        state: { month: '2026-12' },
      });

      const events = await store.events(run.id, 'alice');
      expect(events.map((e) => [e.type, e.explanation]).reverse()).toEqual([
        [
          'created',
          'Started a paper run of version 1 on QQQ with $10,000 of paper money. Limits: Assets it may buy: QQQ; Most of the money in one asset: 100%; Largest single buy: $10,000; Stop after a fall from the peak of: 25%; Stop after a one-day fall of: no one-day limit; Trading costs allowed a year: 1% of the money; Widest spread it may pay: 1.00% round trip.',
        ],
        ['params', 'Changed average length in trading days from 200 to 150.'],
        [
          'hold',
          'Stopped at a limit: down 21% from its peak, over the 20% limit',
        ],
        ['hold', 'Paused: paused by you'],
        [
          'release',
          'Lifted the user hold. Still held: Stopped at a limit: down 21% from its peak, over the 20% limit.',
        ],
        ['release', 'Lifted the limit hold. The run steps again.'],
        [
          'decision',
          'First decision: targets all cash. Not met: QQQ above its 200-day average (650.99 vs 682.56).',
        ],
      ]);

      // A stop at a limit is lifted only by new limits the user approves.
      await store.hold(
        run.id,
        'limit',
        'down 26.0% from its peak of $10,000, at your 25% limit',
      );
      await expect(
        store.setLimits(run.id, 'alice', { ...run.limits, leverage: 2 }),
      ).rejects.toThrow('unknown limit leverage');
      await expect(store.setLimits(run.id, 'bob', run.limits)).rejects.toThrow(
        /not found/,
      );
      const loosened = await store.setLimits(run.id, 'alice', {
        ...run.limits,
        maxDrawdownPct: 35,
      });
      expect(loosened.holds).toEqual([]);
      expect((await store.events(run.id, 'alice'))[0].explanation).toBe(
        'You changed stop after a fall from the peak of from 25% to 35%. The stop at a limit is lifted; the run checks the new limits at its next step.',
      );

      expect(await store.killAll('incident 42')).toBeGreaterThanOrEqual(1);
      expect((await store.getRun(run.id)).holdReasons).toEqual([
        'Stopped by Oren: incident 42',
      ]);
      await expect(store.lift(run.id, 'kill', 'user', 'alice')).rejects.toThrow(
        /lifted by Oren/,
      );
    });
  },
);
