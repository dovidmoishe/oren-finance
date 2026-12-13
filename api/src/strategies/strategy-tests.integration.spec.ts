import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { SessionClose } from '../coingecko/coingecko.client';
import * as schema from '../database/schema';
import { isNyseTradingDay } from '../paper/market-data';
import { StrategySandbox } from './sandbox';
import {
  StrategyTestData,
  TestDataError,
  type PinnedTestSources,
  type TestData,
} from './strategy-test-data';
import { StrategyTestService, TESTS_PER_DAY } from './strategy-tests.service';
import { StrategyTestStore } from './strategy-tests.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const DAY = 86_400_000;

/** 300 warm-up sessions at 100, then the window above the average. */
function closes(sessions: number[]): SessionClose[] {
  const out: SessionClose[] = [];
  for (let d = sessions[0] - DAY; out.length < 300; d -= DAY)
    if (isNyseTradingDay(d)) out.unshift({ session: d, close: 100 });
  for (const s of sessions) out.push({ session: s, close: 105 });
  return out;
}

/** Stands in for CoinGecko: the network edge. */
class FixtureData {
  pin(tickers: string[]) {
    return Promise.resolve({
      sources: tickers.map((asset) => ({
        asset,
        assetId: asset.toLowerCase(),
        source: 'coingecko',
        coingeckoId: 'nasdaq-xstock',
        mint: null,
        sessionsBefore: 0,
      })),
    });
  }

  fail = false;
  calls: string[][] = [];
  /** The pinned sources each load replayed; null when it had to resolve again. */
  pinned: (PinnedTestSources | null | undefined)[] = [];
  load(
    tickers: string[],
    sessions: number[],
    _now?: Date,
    pinned?: PinnedTestSources | null,
  ): Promise<TestData> {
    this.calls.push(tickers);
    this.pinned.push(pinned);
    if (this.fail)
      return Promise.reject(
        new TestDataError('Prices for NVDA are unavailable'),
      );
    const s = closes(sessions);
    const src = (asset: string) => ({
      asset,
      source: 'coingecko' as const,
      coingeckoId: 'nasdaq-xstock',
      mint: null,
      sessionsBefore: 300,
    });
    return Promise.resolve({
      series: Object.fromEntries(tickers.map((t) => [t, s])),
      index: s,
      // As the loader: the pinned sources, or ones pinned now for an older test.
      sources:
        pinned?.sources.map((p) => ({ ...p, sessionsBefore: 300 })) ??
        tickers.map((t) => ({ ...src(t), assetId: t.toLowerCase() })),
      indexSource: src('QQQ'),
      warnings: [],
    });
  }
}

(url ? describe : describe.skip)(
  'strategy tests on isolated PostgreSQL',
  () => {
    let admin: ReturnType<typeof postgres>;
    let client: ReturnType<typeof postgres>;
    let sandbox: StrategySandbox;
    let versions: StrategyVersionStore;
    let store: StrategyTestStore;
    let service: StrategyTestService;
    let data: FixtureData;
    let versionId: string;
    const namespace = 'strategy_tests_' + randomUUID().replaceAll('-', '');

    beforeAll(async () => {
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
        throw new Error('Use a disposable local database');
      admin = postgres(url!, { onnotice: () => {} });
      await admin.unsafe('create schema ' + namespace);
      client = postgres(url!, {
        connection: { search_path: namespace },
        onnotice: () => {},
      });
      for (const file of [
        '0043_strategy_templates',
        '0046_strategy_tests',
        '0065_strategy_test_recovery',
      ])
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
      store = new StrategyTestStore(db);
      data = new FixtureData();
      service = new StrategyTestService(
        store,
        versions,
        // The fixture implements the one method the service calls.
        data as unknown as StrategyTestData,
        sandbox,
        null,
      );
      versionId = (await versions.publishBuiltin('market-switch')).id;
    });

    afterAll(async () => {
      sandbox?.dispose();
      await client?.end();
      await admin?.unsafe(`drop schema ${namespace} cascade`);
      await admin?.end();
    });

    beforeEach(async () => {
      data.fail = false;
      await client`delete from strategy_tests`;
    });

    it('runs a test in the background and stores plays, equity and a template summary', async () => {
      const { test, done } = await service.start('alice', versionId, {
        startingUsd: 2500,
        params: { average_days: 20, check: 'daily' },
      });
      expect(test).toMatchObject({
        status: 'running',
        assets: ['QQQ'],
        startingUsd: 2500,
        params: {
          asset: 'QQQ',
          average_days: 20,
          check: 'daily',
          min_breadth_pct: 0,
        },
        result: null,
      });
      await done;
      const out = await service.get(test.id, 'alice');
      expect(out.status).toBe('done');
      expect(out.windowEnd).toBe(out.result!.window.to);
      expect(out.result!.days).toHaveLength(10);
      expect(out.result!.days[0].plays[0]).toMatchObject({
        kind: 'buy',
        asset: 'QQQ',
      });
      expect(out.result!.days[1].plays[0].kind).toBe('hold');
      expect(out.summaryModel).toBe('template');
      expect(out.summary).toMatch(/not a prediction/);
      expect(out.endUsd).toBe(out.result!.endUsd);
      expect(out.finishedAt).not.toBeNull();
      // Lists carry the outcome without the full result.
      const [listed] = await service.list('alice', versionId);
      expect(listed).toMatchObject({
        id: test.id,
        result: null,
        endUsd: out.result!.endUsd,
      });
      await expect(service.get(test.id, 'bob')).rejects.toThrow(/not found/);
      expect(await service.list('bob')).toEqual([]);
    });

    it('persists the identical replay if the model factory fails after computation', async () => {
      const unavailable = new StrategyTestService(
        store,
        versions,
        data as unknown as StrategyTestData,
        sandbox,
        () => {
          throw new Error('private-provider-error');
        },
      );
      const now = new Date('2026-11-20T23:00:00Z');
      const baseline = await service.start('alice', versionId, {}, now);
      await baseline.done;
      const replay = await unavailable.start('alice', versionId, {}, now);
      await replay.done;
      const expected = await service.get(baseline.test.id, 'alice');
      expect(expected.status).toBe('done');
      expect(await service.get(replay.test.id, 'alice')).toMatchObject({
        status: 'done',
        result: expected.result,
        summary: expected.summary,
        summaryModel: 'template',
      });
    });

    it('tests a stock in place of the default asset', async () => {
      const { test, done } = await service.start('alice', versionId, {
        assets: ['nvda'],
        params: { asset: 'NVDA' },
      });
      await done;
      expect(data.calls.at(-1)).toEqual(['NVDA']);
      expect((await service.get(test.id, 'alice')).status).toBe('done');
    });

    it('tests a preset or custom window and stores its dates', async () => {
      const month = await service.start('alice', versionId, { period: '1m' });
      await month.done;
      const m = await service.get(month.test.id, 'alice');
      expect(m.result!.days).toHaveLength(21);
      await client`delete from strategy_tests`;

      const custom = await service.start('alice', versionId, {
        from: '2026-03-02',
        to: '2026-03-13',
      });
      expect(custom.test).toMatchObject({
        windowStart: '2026-03-02',
        windowEnd: '2026-03-13',
      });
      await custom.done;
      const c = await service.get(custom.test.id, 'alice');
      expect(c.status).toBe('done');
      expect(c.result!.window).toMatchObject({
        from: '2026-03-02',
        to: '2026-03-13',
        sessions: 10,
      });
    });

    it('refuses a window it cannot test before storing anything', async () => {
      await expect(
        service.start('alice', versionId, {
          from: '2026-03-12',
          to: '2026-03-13',
        }),
      ).rejects.toThrow(/at least 5 trading days/);
      expect(await service.list('alice')).toEqual([]);
    });

    it('refuses params outside the schema before storing anything', async () => {
      await expect(
        service.start('alice', versionId, { params: { average_days: 5 } }),
      ).rejects.toThrow(/average_days must be between 20 and 250/);
      await expect(
        service.start('alice', versionId, { params: { asset: 'TSLA' } }),
      ).rejects.toThrow(/must be in the run's assets/);
      expect(await service.list('alice')).toEqual([]);
    });

    it('stores a data failure with a message the page can show', async () => {
      data.fail = true;
      const { test, done } = await service.start('alice', versionId, {});
      await done;
      expect(await service.get(test.id, 'alice')).toMatchObject({
        status: 'failed',
        error: 'Prices for NVDA are unavailable',
        result: null,
      });
    });

    it(`allows ${TESTS_PER_DAY} tests a day per user`, async () => {
      await client`
      insert into strategy_tests (owner_id, version_id, assets, params, starting_usd, status, finished_at, result)
      select 'carol', ${versionId}, '["QQQ"]', '{}', 10000, 'failed', now(), null
      from generate_series(1, ${TESTS_PER_DAY})`;
      await expect(service.start('carol', versionId, {})).rejects.toThrow(
        /10 tests a day/,
      );
      // Yesterday's tests do not count.
      await client`update strategy_tests set created_at = now() - interval '25 hours' where owner_id = 'carol'`;
      const { done } = await service.start('carol', versionId, {});
      await done;
      // Other users are unaffected.
      await (
        await service.start('dave', versionId, {})
      ).done;
    });

    it('claims test slots atomically, so a burst cannot pass the caps', async () => {
      const burst = (owner: string) =>
        Promise.allSettled(
          Array.from({ length: 6 }, () => service.start(owner, versionId, {})),
        );
      // A test already running: every start in the burst is refused.
      await client`
      insert into strategy_tests (owner_id, version_id, assets, params, starting_usd)
      values ('erin', ${versionId}, '["QQQ"]', '{}', 10000)`;
      const busy = await burst('erin');
      expect(busy.every((r) => r.status === 'rejected')).toBe(true);
      expect(
        busy.map((r) => (r.status === 'rejected' ? String(r.reason) : '')),
      ).toEqual(Array(6).fill(expect.stringMatching(/already running/)));
      // One slot left today: exactly one start in the burst gets it.
      await client`
      insert into strategy_tests (owner_id, version_id, assets, params, starting_usd, status, finished_at)
      select 'frank', ${versionId}, '["QQQ"]', '{}', 10000, 'failed', now()
      from generate_series(1, ${TESTS_PER_DAY - 1})`;
      const last = await burst('frank');
      const started = last.flatMap((r) =>
        r.status === 'fulfilled' ? [r.value] : [],
      );
      expect(started).toHaveLength(1);
      await started[0].done;
      const [{ n }] = await client<{ n: number }[]>`
      select count(*)::int as n from strategy_tests where owner_id = 'frank'`;
      expect(n).toBe(TESTS_PER_DAY);
    });

    it('replays the sources pinned at the start, also when recovering', async () => {
      // Catches a replay or recovery resolving coins again, so a test could
      // read a different series than the one it was started on.
      const first = await service.start('alice', versionId, { period: '1m' });
      await first.done;
      const pinned = {
        refs: { QQQ: { assetId: 'qqq', coingeckoId: 'nasdaq-xstock' } },
        sources: [expect.objectContaining({ asset: 'QQQ', assetId: 'qqq' })],
      };
      expect(data.pinned.at(-1)).toEqual(pinned);
      const [row] = await client<{ id: string }[]>`
        insert into strategy_tests(owner_id,version_id,assets,params,starting_usd,window_start,window_end,sources,created_at)
        select owner_id,version_id,assets,params,starting_usd,window_start,window_end,sources,now()-interval '11 minutes'
        from strategy_tests where id=${first.test.id} returning id`;
      await client`update strategy_tests set status='failed' where id=${first.test.id}`;
      await service.recover();
      expect((await service.get(row.id, 'alice')).status).toBe('done');
      expect(data.pinned.at(-1)).toEqual(pinned);
    });

    it('recovers an abandoned replay once across two workers without calling the model or accepting late failures', async () => {
      const baseline = await service.start('alice', versionId, {
        period: '1m',
      });
      await baseline.done;
      const expected = await service.get(baseline.test.id, 'alice');
      const [row] = await client<{ id: string }[]>`
        insert into strategy_tests(owner_id,version_id,assets,params,starting_usd,window_start,window_end,created_at)
        select owner_id,version_id,assets,params,starting_usd,window_start,window_end,now()-interval '11 minutes'
        from strategy_tests where id=${baseline.test.id} returning id`;
      const model = jest.fn(() => {
        throw new Error('unexpected inference');
      });
      const restarted = new StrategyTestService(
        store,
        versions,
        data as unknown as StrategyTestData,
        sandbox,
        model,
      );
      const calls = data.calls.length;
      await Promise.all([restarted.recover(), restarted.recover()]);
      expect(data.calls.length - calls).toBe(1);
      expect(model).not.toHaveBeenCalled();
      expect(await service.get(row.id, 'alice')).toMatchObject({
        status: 'done',
        summaryModel: 'template',
        result: expected.result,
      });
    });

    it('fences an old worker and stops after the single recovery lease expires', async () => {
      const [row] = await client<{ id: string }[]>`
        insert into strategy_tests(owner_id,version_id,assets,params,starting_usd,window_start,window_end,created_at)
        values ('alice',${versionId},'["QQQ"]','{}',10000,'2026-02-02','2026-02-24',now()-interval '11 minutes') returning id`;
      await store.claimRecovery(new Date());
      expect(await store.fail(row.id, 'late failure')).toBeNull();
      await client`update strategy_tests set recovered_at=now()-interval '11 minutes' where id=${row.id}`;
      await service.recover();
      expect(await service.get(row.id, 'alice')).toMatchObject({
        status: 'failed',
      });
      expect(await store.claimRecovery(new Date())).toBeNull();
    });

    it('marks a test whose worker died as failed when it is read', async () => {
      const [row] = await client<{ id: string }[]>`
      insert into strategy_tests (owner_id, version_id, assets, params, starting_usd, created_at)
      values ('alice', ${versionId}, '["QQQ"]', '{}', 10000, now() - interval '11 minutes')
      returning id`;
      expect(await service.get(row.id, 'alice')).toMatchObject({
        status: 'failed',
        error: 'The test stopped before it finished',
      });
      // A finished test is never moved again.
      expect(await store.fail(row.id, 'again')).toBeNull();
    });

    it('holds starting money and finished states to the table constraints', async () => {
      await expect(
        client`insert into strategy_tests (owner_id, version_id, assets, params, starting_usd)
        values ('alice', ${versionId}, '[]', '{}', 50)`,
      ).rejects.toThrow(/check/);
      await expect(
        client`insert into strategy_tests (owner_id, version_id, assets, params, starting_usd, status, finished_at)
        values ('alice', ${versionId}, '[]', '{}', 500, 'done', now())`,
      ).rejects.toThrow(/check/);
    });
  },
);
