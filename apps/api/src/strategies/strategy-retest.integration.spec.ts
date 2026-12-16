import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { SessionClose } from '../coingecko/coingecko.client';
import * as schema from '../database/schema';
import { isNyseTradingDay } from '../paper/market-data';
import { StrategySandbox } from './sandbox';
import { StrategyRetester } from './strategy-retester';
import { StrategyRunStore } from './strategy-runs.store';
import {
  TestDataError,
  type StrategyTestData,
  type TestData,
} from './strategy-test-data';
import { StrategyTestService } from './strategy-tests.service';
import { StrategyTestStore } from './strategy-tests.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';
import { StrategyWatchStore } from './strategy-watch.store';
import { StrategyWatcher } from './strategy-watcher';

jest.setTimeout(60000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const DAY = 86_400_000;
// Thursday 2026-12-10, 17:00 in New York.
const NOW = new Date('2026-12-10T22:00:00Z');
const REFS = { QQQ: { assetId: 'invesco-qqq', mint: 'QQQx', decimals: 8 } };

/** Stands in for CoinGecko, the network edge: flat warm-up at 100, then the window's closes. */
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

  window: (i: number) => number = () => 105;
  fail = false;
  load(tickers: string[], sessions: number[]): Promise<TestData> {
    if (this.fail)
      return Promise.reject(
        new TestDataError('Prices for QQQ are unavailable'),
      );
    const s: SessionClose[] = [];
    for (let d = sessions[0] - DAY; s.length < 300; d -= DAY)
      if (isNyseTradingDay(d)) s.unshift({ session: d, close: 100 });
    sessions.forEach((session, i) =>
      s.push({ session, close: this.window(i) }),
    );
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
      sources: tickers.map(src),
      indexSource: src('QQQ'),
      warnings: [],
    });
  }
}

(url ? describe : describe.skip)('the Re-tester on isolated PostgreSQL', () => {
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  let sandbox: StrategySandbox;
  let runs: StrategyRunStore;
  let versions: StrategyVersionStore;
  let watch: StrategyWatchStore;
  let retester: StrategyRetester;
  let data: FixtureData;
  const namespace = 'retest_test_' + randomUUID().replaceAll('-', '');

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
      '0055_strategy_watch',
      '0056_strategy_retest',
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
    const db = drizzle(client, { schema });
    versions = new StrategyVersionStore(
      db,
      sandbox,
      await testStrategySecrets(db),
    );
    runs = new StrategyRunStore(db, versions);
    watch = new StrategyWatchStore(db);
    data = new FixtureData();
    // The fixture implements the one method the service calls.
    const tests = new StrategyTestService(
      new StrategyTestStore(db),
      versions,
      data as unknown as StrategyTestData,
      sandbox,
      null,
    );
    retester = new StrategyRetester(watch, runs, versions, tests, null);
  });

  afterAll(async () => {
    sandbox?.dispose();
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  async function startRun(ownerId: string) {
    const v = await versions.publishBuiltin('market-switch');
    const run = await runs.startRun({
      ownerId,
      versionId: v.id,
      mode: 'paper',
      assets: ['QQQ'],
      params: { check: 'daily', average_days: 20 },
      refs: REFS,
    });
    return run.id;
  }

  it('flags drift when a month of prices makes it trade far more than its backtest, and resolves it later', async () => {
    const runId = await startRun('alice');
    // Above and below the 20-day average on alternate days: the switch flips
    // daily. Small swings, so the losses stay inside the 25% stop.
    data.window = (i) => (i % 2 ? 99 : 101);
    await retester.retest(runId, NOW);
    const [f] = await watch.open(runId);
    expect(f.kind).toBe('drift');
    expect(Number(f.facts.changes)).toBeGreaterThanOrEqual(10);
    expect(f.facts.backtestChangesPerMonth).toBe(0.1);
    expect(f.note).toContain(
      'It no longer behaves the way it did when you approved it.',
    );
    // The retest is a saved strategy test the user can open.
    const [test] =
      await client`select id, status from strategy_tests where id = ${String(f.facts.testId)}`;
    expect(test.status).toBe('done');

    // Next month it behaves like its backtest again.
    data.window = () => 105;
    await retester.retest(runId, new Date(+NOW + 1));
    expect(await watch.open(runId)).toEqual([]);
  });

  it('leaves a daily watch finding alone and the daily watch leaves drift alone', async () => {
    const runId = await startRun('bob');
    data.window = (i) => (i % 2 ? 90 : 110);
    await retester.retest(runId, NOW);
    await new StrategyWatcher(watch, runs, versions, null).watch(runId, NOW);
    expect((await watch.open(runId)).map((f) => f.kind)).toEqual(['drift']);
  });

  it('rewrites the note and the test link when a new month still drifts', async () => {
    const runId = await startRun('dave');
    data.window = (i) => (i % 2 ? 90 : 110);
    await retester.retest(runId, NOW);
    const [first] = await watch.open(runId);
    // A month later (here: the next session's window) it still flips daily.
    await retester.retest(runId, new Date(+NOW + DAY));
    const [second] = await watch.open(runId);
    expect(second.id).toBe(first.id);
    expect(second.facts.testId).not.toBe(first.facts.testId);
    expect(second.note).toContain(String(second.facts.from));
    expect(second.note).not.toBe(first.note);
  });

  it('holds a failed retest back until the next day instead of the next tick', async () => {
    const runId = await startRun('erin');
    await client`update strategy_runs set created_at = '2026-11-01' where id = ${runId}`;
    data.fail = true;
    try {
      await retester.tick(NOW);
    } finally {
      data.fail = false;
    }
    expect(await watch.claimRetest('2026-12-10', 30, 100)).not.toContain(runId);
    expect(await watch.claimRetest('2026-12-11', 30, 100)).toContain(runId);
    const [row] =
      await client`select status from strategy_tests where owner_id = 'erin'`;
    expect(row.status).toBe('failed');
  });

  it('claims a run once it is a month old, once per month', async () => {
    const runId = await startRun('carol');
    expect(await watch.claimRetest('2026-12-10')).not.toContain(runId);
    await client`update strategy_runs set created_at = '2026-11-01' where id = ${runId}`;
    const [a, b] = await Promise.all([
      watch.claimRetest('2026-12-10', 30, 100),
      watch.claimRetest('2026-12-10', 30, 100),
    ]);
    expect([...a, ...b].filter((id) => id === runId)).toHaveLength(1);
    await watch.finishRetest(runId, '2026-12-10');
    expect(await watch.claimRetest('2026-12-20', 30, 100)).not.toContain(runId);
    expect(await watch.claimRetest('2027-01-09', 30, 100)).toContain(runId);
  });
});
