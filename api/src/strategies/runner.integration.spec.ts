import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import * as schema from '../database/schema';
import { INDEX_REF, StrategyRunner, type StrategyMarket } from './runner';
import { StrategySandbox } from './sandbox';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';

jest.setTimeout(60000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const QQQ_MINT = 'QQQxMint';
const DAY = 86_400_000;

/** A market with one price per asset, quotes at that price less half the spread each way. */
class FakeMarket implements StrategyMarket {
  open = true;
  down = false;
  /** Quotes fail, as on a Jupiter 429 or timeout. */
  quotesDown = false;
  spreadBps = 60;
  series: Record<string, number[]> = {};
  regular() {
    return this.open;
  }
  closes(ref: { assetId: string }) {
    if (this.down) return Promise.reject(new Error('feed timeout'));
    return Promise.resolve(this.series[ref.assetId] ?? []);
  }
  price(assetId: string) {
    return this.series[assetId].at(-1)!;
  }
  quote(mint: string, side: 'buy' | 'sell', amountRaw: bigint) {
    if (this.quotesDown) return Promise.reject(new Error('jupiter 429'));
    const p = this.price(mint === QQQ_MINT ? 'qqq' : mint);
    const keep = 1 - this.spreadBps / 2 / 10_000;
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
  'strategy paper runs on isolated PostgreSQL',
  () => {
    let admin: ReturnType<typeof postgres>;
    let client: ReturnType<typeof postgres>;
    let sandbox: StrategySandbox;
    let store: StrategyRunStore;
    let steps: StrategyStepStore;
    let versions: StrategyVersionStore;
    let market: FakeMarket;
    let runner: StrategyRunner;
    const namespace = 'strategy_runner_' + randomUUID().replaceAll('-', '');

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
      await client.unsafe(
        readFileSync(
          resolve(__dirname, '../../lib/db/migrations/0057_agent_names.sql'),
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
      market = new FakeMarket();
      runner = new StrategyRunner(store, steps, versions, sandbox, market);
    });

    beforeEach(() => {
      market.open = true;
      market.down = false;
      market.quotesDown = false;
      market.spreadBps = 60;
    });

    afterAll(async () => {
      sandbox?.dispose();
      await client?.end();
      await admin?.unsafe(`drop schema ${namespace} cascade`);
      await admin?.end();
    });

    async function startSwitch(limits?: Record<string, unknown>) {
      const v = await versions.ensureBuiltin('market-switch');
      if (v.status === 'draft')
        await versions.recordGates(v.id, {
          hash: v.sha256,
          passed: true,
          gates: [],
          warnings: [],
        } as unknown as GateReport);
      const base = await store.startRun({
        ownerId: 'alice',
        versionId: v.id,
        mode: 'paper',
        assets: ['QQQ'],
        params: { check: 'daily' },
        refs: { QQQ: { assetId: 'qqq', mint: QQQ_MINT, decimals: 8 } },
      });
      if (limits)
        await store.setLimits(base.id, 'alice', { ...base.limits, ...limits });
      return base.id;
    }
    const step = async (id: string, at: string) =>
      runner.step(await store.getRun(id), new Date(at));
    const events = async (id: string) =>
      (await store.events(id, 'alice'))
        .reverse()
        .map((e) => [e.type, e.explanation]);

    it('buys on the first decision, decides once a day, then sells when its check flips', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();

      await step(id, '2026-12-01T15:00:00Z');
      let run = await store.getRun(id, 'alice');
      expect(Object.keys(run.book!.positions)).toEqual(['QQQ']);
      expect(+run.book!.cashUsdcRaw).toBeLessThan(200 * 1e6);
      expect(run.book!.costs).toHaveLength(1);
      expect(run.nextAt!.toISOString()).toBe('2026-12-01T16:00:00.000Z');
      const first = await events(id);
      expect(first[1][0]).toBe('decision');
      expect(first[1][1]).toMatch(
        /^First decision: targets QQQ 100%\. Met: QQQ above its 200-day average/,
      );
      expect(first[2][0]).toBe('fill');
      expect(first[2][1]).toMatch(
        /^Bought [\d.]+ QQQ for \$10,000\. The strategy targets QQQ at 100%: QQQ above its 200-day average \(549\.5 vs 499\.25\)\. Quoted round trip 0\.6\d%\. It sells if QQQ above its 200-day average stops being true\.$/,
      );

      // Later the same day: marks only, no second decision.
      await step(id, '2026-12-01T18:00:00Z');
      expect((await events(id)).length).toBe(first.length);

      // Next day QQQ closes far below its average: the check flips and it sells.
      market.series.qqq = [...rising(299), 490];
      market.series[INDEX_REF.assetId] = market.series.qqq;
      await step(id, '2026-12-02T15:00:00Z');
      const next = (await events(id)).slice(first.length);
      expect(next.map((e) => e[0])).toEqual(['summary', 'decision', 'fill']);
      expect(next[0][1]).toMatch(
        /^2026-12-01: worth \$9,9\d\d.*holding QQQ 100%\. 1 trade\.$/,
      );
      expect(next[1][1]).toBe(
        'Now targets all cash, from QQQ 100%. Changed: QQQ above its 200-day average (490 vs 499.25) is no longer met.',
      );
      expect(next[2][1]).toMatch(
        /^Sold [\d.]+ QQQ for \$8,\d{3}\. The strategy targets QQQ at 0%: QQQ above its 200-day average \(490 vs 499\.25\)\. It buys back once QQQ above its 200-day average is met\.$/,
      );
      run = await store.getRun(id, 'alice');
      expect(run.book!.positions).toEqual({});
    });

    it('skips a buy whose quoted spread is over the limit', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      market.spreadBps = 150;
      const id = await startSwitch();
      await step(id, '2026-12-01T15:00:00Z');
      const log = await events(id);
      expect(log.at(-1)).toEqual([
        'skip',
        'Skipped buying $10,000 of QQQ: the quoted spread on QQQ was 1.51%, wider than your 1.00% limit. It tries again at the next decision.',
      ]);
      expect((await store.getRun(id, 'alice')).book!.positions).toEqual({});
      market.spreadBps = 60;
    });

    it('stops at the drawdown limit, sells everything and waits for new limits', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch({ maxDrawdownPct: 10 });
      await step(id, '2026-12-01T15:00:00Z');
      // A 20% fall within the day, before the strategy's next decision.
      market.series.qqq = [...rising(299), 549.5 * 0.8];
      await step(id, '2026-12-01T18:00:00Z');
      const run = await store.getRun(id, 'alice');
      expect(run.status).toBe('held');
      expect(run.holdReasons[0]).toMatch(
        /^Stopped at a limit: down 2\d\.\d% from its peak of \$10,000, at your 10% limit$/,
      );
      expect(run.book!.positions).toEqual({});
      const log = await events(id);
      expect(log.at(-2)![1]).toMatch(
        /^Sold [\d.]+ QQQ for \$7,\d{3}(\.\d\d)? to stop at a limit\.$/,
      );
      expect(log.at(-1)![1]).toMatch(
        /^Stopped at a limit: .*Sold QQQ for \$7,.*; the money is in cash\. It restarts only with new limits you approve\.$/,
      );
      // Held at a limit: nothing trades on later steps.
      market.series.qqq = rising(300);
      await step(id, '2026-12-02T15:00:00Z');
      expect((await store.getRun(id, 'alice')).book!.positions).toEqual({});
    });

    it('holds on a price-feed outage, recovers by itself, and waits while the market is shut', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();
      market.down = true;
      await step(id, '2026-12-01T15:00:00Z');
      let run = await store.getRun(id, 'alice');
      expect(run.holdReasons[0]).toMatch(
        // Provider error text never reaches the user.
        /^Waiting for fresh prices: prices unavailable since 15:00 UTC$/,
      );
      expect(+run.nextAt! - Date.parse('2026-12-01T15:00:00Z')).toBe(
        15 * 60_000,
      );
      market.down = false;
      await step(id, '2026-12-01T15:15:00Z');
      run = await store.getRun(id, 'alice');
      expect(run.status).toBe('running');
      expect(Object.keys(run.book!.positions)).toEqual(['QQQ']);
      market.open = false;
      const before = await events(id);
      await step(id, '2026-12-02T03:00:00Z');
      expect(await events(id)).toEqual(before);
      market.open = true;
      expect(
        +(await store.getRun(id)).nextAt! - Date.parse('2026-12-02T03:00:00Z'),
      ).toBe(30 * 60_000);
    });

    it('trades on a retry when quotes failed after the day was decided', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();
      await step(id, '2026-12-01T15:00:00Z');
      const before = (await events(id)).length;

      // The check flips, the decision is recorded, then pricing the sale fails.
      market.series.qqq = [...rising(299), 490];
      market.series[INDEX_REF.assetId] = market.series.qqq;
      market.quotesDown = true;
      await expect(step(id, '2026-12-02T15:00:00Z')).rejects.toThrow(
        /jupiter 429/,
      );
      expect((await events(id)).slice(before).map((e) => e[0])).toEqual([
        'summary',
        'decision',
      ]);
      expect(Object.keys((await store.getRun(id)).book!.positions)).toEqual([
        'QQQ',
      ]);

      // The retry sells to the recorded decision without deciding again.
      market.quotesDown = false;
      await step(id, '2026-12-02T15:15:00Z');
      const log = (await events(id)).slice(before);
      expect(log.map((e) => e[0])).toEqual(['summary', 'decision', 'fill']);
      expect(log[2][1]).toMatch(/^Sold [\d.]+ QQQ/);
      expect((await store.getRun(id)).book!.positions).toEqual({});
      // Applied once: a later step that day does not trade again.
      await step(id, '2026-12-02T16:15:00Z');
      expect((await events(id)).slice(before)).toEqual(log);
    });

    it('writes the day before once, even when the next step keeps failing', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();
      await step(id, '2026-12-01T15:00:00Z');
      market.quotesDown = true;
      for (const at of ['2026-12-02T15:00:00Z', '2026-12-02T15:15:00Z'])
        await expect(step(id, at)).rejects.toThrow(/jupiter 429/);
      market.quotesDown = false;
      await step(id, '2026-12-02T15:30:00Z');
      const summaries = (await events(id)).filter((e) => e[0] === 'summary');
      expect(summaries).toHaveLength(1);
      expect(summaries[0][1]).toMatch(/^2026-12-01: worth/);
    });

    it("keeps a failed step's saved work when the worker reschedules it", async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();
      await step(id, '2026-12-01T15:00:00Z');
      const bought = (await store.getRun(id)).book!;
      await steps.reschedule(id, new Date('2026-12-01T15:15:00Z'));
      const run = await store.getRun(id);
      expect(run.book).toEqual(bought);
      expect(run.nextAt!.toISOString()).toBe('2026-12-01T15:15:00.000Z');
    });

    it('claims due runs once, so two workers never step the same run', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      await startSwitch();
      const [a, b] = await Promise.all([
        steps.claimDue(50),
        steps.claimDue(50),
      ]);
      const ids = [...a, ...b].map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBeGreaterThan(0);
      void DAY;
    });
  },
);
