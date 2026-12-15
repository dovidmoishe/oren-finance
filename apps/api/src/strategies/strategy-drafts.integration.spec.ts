import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../database/schema';
import { StrategySandbox } from './sandbox';
import { StrategyDraftService } from './strategy-drafts.service';
import {
  DAILY_DRAFT_LIMIT,
  DraftInProgressError,
  DraftLimitError,
  StrategyDraftStore,
  type NewDraft,
} from './strategy-drafts.store';
import type { StrategyDraftWorker } from './strategy-drafts.worker';
import { StrategyVersionStore } from './strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;

/** Tokens catalog stand-in: QQQ trades as a token. */
const tradable = (tickers: string[]) =>
  Object.fromEntries(
    tickers
      .filter((t) => t === 'QQQ')
      .map((t) => [t, { assetId: 'invesco-qqq', mint: 'qqq-mint' }]),
  );

const migration = (name: string) =>
  readFileSync(
    resolve(__dirname, '../../lib/db/migrations', name),
    'utf8',
  ).replaceAll('--> statement-breakpoint', '');

(url ? describe : describe.skip)(
  'strategy drafts on isolated PostgreSQL',
  () => {
    let admin: ReturnType<typeof postgres>;
    let client: ReturnType<typeof postgres>;
    let sandbox: StrategySandbox;
    let drafts: StrategyDraftStore;
    let versions: StrategyVersionStore;
    let service: StrategyDraftService;
    let historyDir: string;
    const kicks: number[] = [];
    const namespace = 'drafts_test_' + randomUUID().replaceAll('-', '');
    const draft = (
      ownerId: string,
      over: Partial<NewDraft> = {},
    ): NewDraft => ({
      ownerId,
      threadId: null,
      thesis: 'Hold QQQ while it is above its 200-day average',
      assets: ['QQQ'],
      cadence: null,
      revisesVersionId: null,
      authorModel: 'gpt-5.5',
      ...over,
    });

    beforeAll(async () => {
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
        throw new Error('Use a disposable local database');
      admin = postgres(url!, { onnotice: () => {} });
      await admin.unsafe('create schema ' + namespace);
      client = postgres(url!, {
        connection: { search_path: namespace },
        onnotice: () => {},
      });
      await client.unsafe(migration('0043_strategy_templates.sql'));
      await client.unsafe(migration('0045_strategy_drafts.sql'));
      await client.unsafe(migration('0057_agent_names.sql'));
      sandbox = await StrategySandbox.create();
      const db = drizzle(client, { schema });
      versions = new StrategyVersionStore(
        db,
        sandbox,
        await testStrategySecrets(db),
      );
      drafts = new StrategyDraftStore(db, await testStrategySecrets(db));
      historyDir = mkdtempSync(join(tmpdir(), 'oren-history-'));
      writeFileSync(
        join(historyDir, 'tiingo-QQQ-1998-01-01-2026-11-28.json'),
        '{}',
      );
      const worker = {
        available: () => true,
        kick: () => kicks.push(Date.now()),
      } as unknown as StrategyDraftWorker;
      service = new StrategyDraftService(
        drafts,
        versions,
        worker,
        { STRATEGY_HISTORY_DIR: historyDir } as never,
        { resolve: (t: string[]) => Promise.resolve(tradable(t)) },
      );
    });

    afterAll(async () => {
      sandbox?.dispose();
      rmSync(historyDir, { recursive: true, force: true });
      await client?.end();
      await admin?.unsafe(`drop schema ${namespace} cascade`);
      await admin?.end();
    });

    it('runs one draft at a time per owner, even when two arrive together', async () => {
      const results = await Promise.allSettled([
        drafts.create(draft('alice')),
        drafts.create(draft('alice')),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected');
      expect(rejected?.reason).toBeInstanceOf(DraftInProgressError);
      // Someone else's draft is not blocked.
      await expect(drafts.create(draft('bob'))).resolves.toMatchObject({
        status: 'drafting',
        progress: { step: 'queued' },
      });
    });

    it('allows five drafts a day per owner', async () => {
      for (let i = 0; i < DAILY_DRAFT_LIMIT; i++) {
        const row = await drafts.create(draft('carol'));
        await drafts.finish(row.id, 'declined', { reason: 'test' });
      }
      await expect(drafts.create(draft('carol'))).rejects.toBeInstanceOf(
        DraftLimitError,
      );
      await client`update strategy_drafts set created_at = now() - interval '25 hours' where owner_id = 'carol'`;
      await expect(drafts.create(draft('carol'))).resolves.toBeTruthy();
    });

    it('hands each queued draft to one worker only', async () => {
      await client`delete from strategy_drafts`;
      await drafts.create(draft('dan'));
      await drafts.create(draft('erin'));
      const claimed = await Promise.all([
        drafts.claimNext(),
        drafts.claimNext(),
        drafts.claimNext(),
      ]);
      const ids = claimed.filter((c) => c !== null).map((c) => c.ownerId);
      expect(ids.sort()).toEqual(['dan', 'erin']);
      expect(claimed.every((c) => c === null || c.startedAt !== null)).toBe(
        true,
      );
    });

    it('fails drafts a restart orphaned and ones no worker picked up', async () => {
      await client`delete from strategy_drafts`;
      const started = await drafts.create(draft('fay'));
      await drafts.claimNext();
      await drafts.progress(started.id, {
        step: 'testing',
        draft: 1,
        turn: 2,
        label: 'draft 1 · running the gates',
        updatedAt: new Date().toISOString(),
      });
      const queued = await drafts.create(draft('gus'));
      const fresh = await drafts.create(draft('hal'));
      expect(
        await drafts.failStale({ heartbeatMs: 60_000, queuedMs: 60_000 }),
      ).toBe(0);
      await client`update strategy_drafts set heartbeat_at = now() - interval '5 minutes' where id = ${started.id}`;
      await client`update strategy_drafts set created_at = now() - interval '2 hours' where id = ${queued.id}`;
      expect(
        await drafts.failStale({ heartbeatMs: 60_000, queuedMs: 60_000 }),
      ).toBe(2);
      expect(await drafts.get(started.id, 'fay')).toMatchObject({
        status: 'failed',
        reason: 'Oren restarted while drafting this strategy.',
        progress: { label: 'draft 1 · running the gates' },
      });
      expect((await drafts.get(queued.id, 'gus')).reason).toMatch(
        /could not start/,
      );
      expect((await drafts.get(fresh.id, 'hal')).status).toBe('drafting');
      // A draft that already ended is not moved again.
      expect(
        await drafts.finish(started.id, 'declined', { reason: 'late' }),
      ).toBeNull();
      // Progress after the end is ignored.
      await drafts.progress(started.id, {
        step: 'saving',
        draft: 2,
        turn: 3,
        label: 'late',
        updatedAt: new Date().toISOString(),
      });
      expect((await drafts.get(started.id, 'fay')).progress?.label).toBe(
        'draft 1 · running the gates',
      );
    });

    it('keeps the database honest about gated drafts', async () => {
      const row = await drafts.create(draft('ivy'));
      await expect(drafts.finish(row.id, 'gated', {})).rejects.toThrow();
    });

    it('shows a gated draft with its card, periods and default limits, to its owner only', async () => {
      const version = await versions.publishBuiltin('market-switch');
      const view = await service.create({
        ownerId: 'jill',
        thesis: 'Hold QQQ above its 200-day average, otherwise cash',
        assets: ['qqq'],
        cadence: 'daily',
        model: 'claude-opus',
      });
      expect(kicks.length).toBeGreaterThan(0);
      expect(view).toMatchObject({
        status: 'drafting',
        assets: ['QQQ'],
        authorModel: 'claude-opus-5-5',
        result: null,
      });
      await drafts.finish(view.id, 'gated', {
        versionId: version.id,
        agentRunId: 'run-1',
      });
      const gated = await service.get(view.id, 'jill');
      expect(gated.result?.card.name).toBeTruthy();
      expect(gated.result?.periods.length).toBeGreaterThan(0);
      expect(gated.result?.defaultLimits.allowedAssets).toEqual(['QQQ']);
      expect(gated.result?.limitLines.join('\n')).toMatch(/fall from the peak/);
      await expect(service.get(view.id, 'mallory')).rejects.toThrow(
        /not found/,
      );
      expect((await service.list('jill')).map((d) => d.id)).toEqual([view.id]);
      expect((await service.discard(view.id, 'jill')).discarded).toBe(true);
    });

    it('refuses assets the gates have no history for, and revisions of hidden versions', async () => {
      await expect(
        service.create({
          ownerId: 'kim',
          thesis: 'Hold NVDA in uptrends',
          assets: ['NVDA'],
        }),
      ).rejects.toThrow(/no long price history/);
      const mine = await versions.createStrategy({
        ownerId: 'leo',
        authorKind: 'agent',
        name: 'Private',
        summary: 'Not yours.',
        thesis: null,
        source:
          (await versions.ensureBuiltin('market-switch')).source + '\n// leo\n',
        authoring: { model: null, attempts: 1, thesis: null },
      });
      await expect(
        service.revise({
          ownerId: 'kim',
          versionId: mine.id,
          change: 'check weekly',
        }),
      ).rejects.toThrow(/not found/);
    });
  },
);
