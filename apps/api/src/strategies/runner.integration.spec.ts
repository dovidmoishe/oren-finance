import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { GateReport } from '../../types/strategies';
import * as schema from '../database/schema';
import { isNyseTradingDay } from '../paper/market-data';
import { StrategyRunner } from './runner';
import {
  INDEX_REF,
  QuoteUnavailableError,
  type StrategyMarket,
} from './strategy-market';
import { StrategySandbox } from './sandbox';
import { StrategyRunStore } from './strategy-runs.store';
import { StrategyStepStore } from './strategy-steps.store';
import { StrategyVersionStore } from './strategy-versions.store';
import { toUsd } from './paper-trades';
import { tradeRecord } from './trade-record';
import { StrategyWhatIfs } from './strategy-what-if';
import { StrategyWhatIfStore } from './strategy-what-if.store';
import { testStrategySecrets } from '../test/strategy-secrets';

jest.setTimeout(60000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const QQQ_MINT = 'QQQxMint';

/** A market with one price per asset, quotes at that price less half the spread each way. */
class FakeMarket implements StrategyMarket {
  open = true;
  down = false;
  /** Quotes fail, as on a Jupiter 429 or timeout. */
  quotesDown = false;
  /** Quoting throws something other than an outage, as a bug would. */
  quoteBug = false;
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
    if (this.quotesDown)
      return Promise.reject(new QuoteUnavailableError('RateLimited', mint));
    if (this.quoteBug) return Promise.reject(new TypeError('quote bug'));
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

/** The same market, dating each close: what a token-priced agent needs to check freshness. */
class DatedMarket extends FakeMarket {
  /** 00:00 UTC of the latest session the feed has published. */
  lastSession = 0;
  sessionCloses(ref: { assetId: string; coingeckoId?: string }) {
    const closes = this.series[ref.coingeckoId ?? ref.assetId] ?? [];
    const sessions: number[] = [];
    for (let d = this.lastSession; sessions.length < closes.length; d -= DAY)
      if (isNyseTradingDay(d)) sessions.unshift(d);
    return Promise.resolve(
      closes.map((close, i) => ({ session: sessions[i], close })),
    );
  }
}

const DAY = 86_400_000;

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
    let db: ReturnType<typeof drizzle<typeof schema>>;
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
      await client.unsafe(
        readFileSync(
          resolve(
            __dirname,
            '../../lib/db/migrations/0067_strategy_what_ifs.sql',
          ),
          'utf8',
        ).replaceAll('--> statement-breakpoint', ''),
      );
      sandbox = await StrategySandbox.create();
      db = drizzle(client, { schema });
      versions = new StrategyVersionStore(
        db,
        sandbox,
        await testStrategySecrets(db),
      );
      store = new StrategyRunStore(db, versions);
      steps = new StrategyStepStore(db);
      market = new FakeMarket();
      runner = new StrategyRunner(steps, versions, sandbox, market);
    });

    beforeEach(() => {
      market.open = true;
      market.down = false;
      market.quotesDown = false;
      market.quoteBug = false;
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

      // The agent's trade record, read from the fills the runner wrote, adds up to the book's cash.
      const recorded = await store.fills(id, 'alice');
      const record = tradeRecord({
        ...recorded,
        book: run.book!,
        refs: run.refs,
        prices: null,
        limit: 20,
      });
      expect(recorded.complete).toBe(true);
      expect(record.trades.map((t) => t.side)).toEqual(['sell', 'buy']);
      expect(record.realizedUsd).toBeCloseTo(
        toUsd(BigInt(run.book!.cashUsdcRaw)) - 10_000,
        2,
      );
    });

    it('measures each fill against the opposite once later closes arrive, once per check', async () => {
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();
      await step(id, '2026-12-01T15:00:00Z'); // buys
      market.series.qqq = [...rising(299), 490];
      market.series[INDEX_REF.assetId] = market.series.qqq;
      await step(id, '2026-12-02T15:00:00Z'); // sells
      // Events are stamped with the database clock; date them at the steps' simulated times.
      await client.unsafe(
        `update strategy_events set at = case payload->>'side'
           when 'buy' then '2026-12-01T15:00:00Z'::timestamptz
           else '2026-12-02T15:00:00Z'::timestamptz end
         where run_id = $1 and type = 'fill'`,
        [id],
      );

      // QQQ closes 100, 101, 102, ... from 2 Nov: it keeps rising after both trades.
      class RisingSessions extends FakeMarket {
        lastSession = 0;
        sessionCloses(_ref: { assetId: string }, asOf: Date, n: number) {
          const out: { session: number; close: number }[] = [];
          for (
            let d = Date.parse('2026-11-02');
            d <= this.lastSession;
            d += DAY
          )
            if (isNyseTradingDay(d))
              out.push({ session: d, close: 100 + out.length });
          return Promise.resolve(
            out.filter((c) => c.session + DAY <= +asOf).slice(-n),
          );
        }
      }
      const closes = new RisingSessions();
      const whatIfStore = new StrategyWhatIfStore(db);
      const whatIfs = new StrategyWhatIfs(whatIfStore, closes);
      const rows = () => whatIfStore.forRun(id, 'alice');

      closes.lastSession = Date.parse('2026-12-11');
      await whatIfs.tick(new Date('2026-12-12T12:00:00Z'));
      let [sell, buy] = await rows();
      expect([buy.side, sell.side]).toEqual(['buy', 'sell']);
      // Only the 5-session close exists yet: both wait for the rest.
      expect(buy).toMatchObject({ status: 'open', baseSession: '2026-11-30' });
      expect(buy.outcomes.map((o) => o.sessions)).toEqual([5]);
      expect(buy.outcomes[0].effectUsd).toBeGreaterThan(0);
      expect(sell.outcomes[0].effectUsd).toBeLessThan(0);

      // Within the recheck window nothing is read again, even with new closes.
      closes.lastSession = Date.parse('2027-03-31');
      await whatIfs.tick(new Date('2026-12-12T13:00:00Z'));
      expect((await rows())[1].outcomes).toHaveLength(1);

      await whatIfs.tick(new Date('2027-04-01T12:00:00Z'));
      [sell, buy] = await rows();
      expect([buy.status, sell.status]).toEqual(['done', 'done']);
      expect(buy.outcomes.map((o) => o.sessions)).toEqual([5, 20, 60]);
      // A settled row is never measured again.
      expect(
        await whatIfStore.save(buy.eventId, {
          baseSession: null,
          baseClose: null,
          outcomes: [],
          status: 'expired',
        }),
      ).toBe(false);
      expect(await whatIfStore.forRun(id, 'bob')).toEqual([]);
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

    it('holds while quotes are down after the day was decided, then trades by itself', async () => {
      // Catches a quote outage escaping the step: the job's retries would run
      // out and pause the run for the user, where it should wait it out.
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();
      await step(id, '2026-12-01T15:00:00Z');
      const before = (await events(id)).length;
      const cash = (await store.getRun(id)).book!.cashUsdcRaw;

      // The check flips, the decision is recorded, then pricing the sale fails.
      market.series.qqq = [...rising(299), 490];
      market.series[INDEX_REF.assetId] = market.series.qqq;
      market.quotesDown = true;
      await step(id, '2026-12-02T15:00:00Z');
      let run = await store.getRun(id, 'alice');
      expect(run.holdReasons).toEqual([
        'Waiting for fresh prices: quotes unavailable since 15:00 UTC',
      ]);
      expect(run.nextAt!.toISOString()).toBe('2026-12-02T15:15:00.000Z');
      // Nothing of the half-priced trade is saved.
      expect(Object.keys(run.book!.positions)).toEqual(['QQQ']);
      expect(run.book!.cashUsdcRaw).toBe(cash);
      // Still down: the hold stays, without a release and a hold every step.
      await step(id, '2026-12-02T15:15:00Z');
      expect((await events(id)).slice(before).map((e) => e[0])).toEqual([
        'summary',
        'decision',
        'hold',
      ]);

      // Quotes are back: it sells to the recorded decision without deciding again.
      market.quotesDown = false;
      await step(id, '2026-12-02T15:30:00Z');
      const log = (await events(id)).slice(before);
      expect(log.map((e) => e[0])).toEqual([
        'summary',
        'decision',
        'hold',
        'release',
        'fill',
      ]);
      expect(log[4][1]).toMatch(/^Sold [\d.]+ QQQ/);
      run = await store.getRun(id, 'alice');
      expect(run.status).toBe('running');
      expect(run.book!.positions).toEqual({});
      // Applied once: a later step that day does not trade again.
      await step(id, '2026-12-02T16:30:00Z');
      expect((await events(id)).slice(before)).toEqual(log);
    });

    it('writes the day before once, and throws a quote failure that is not an outage', async () => {
      // Catches treating every quote error as an outage: a bug must reach
      // the job's retries (and, in the end, the user) instead of waiting forever.
      market.series = { qqq: rising(300), [INDEX_REF.assetId]: rising(300) };
      const id = await startSwitch();
      await step(id, '2026-12-01T15:00:00Z');
      market.quoteBug = true;
      for (const at of ['2026-12-02T15:00:00Z', '2026-12-02T15:15:00Z'])
        await expect(step(id, at)).rejects.toBeInstanceOf(TypeError);
      expect((await store.getRun(id, 'alice')).status).toBe('running');
      market.quoteBug = false;
      await step(id, '2026-12-02T15:30:00Z');
      const summaries = (await events(id)).filter((e) => e[0] === 'summary');
      expect(summaries).toHaveLength(1);
      expect(summaries[0][1]).toMatch(/^2026-12-01: worth/);
    });

    it('holds a token-priced agent on out-of-date prices, then decides on its pinned coin and records what it read', async () => {
      // Catches a token-priced agent deciding on a stale CoinGecko close, or
      // a decision whose inputs cannot be traced to their coin.
      const dated = new DatedMarket();
      const tokenRunner = new StrategyRunner(steps, versions, sandbox, dated);
      dated.series = { 'nasdaq-xstock': rising(300) };
      const v = await versions.ensureBuiltin('market-switch');
      const run = await store.startRun({
        ownerId: 'tokens-owner',
        versionId: v.id,
        mode: 'paper',
        assets: ['QQQ'],
        params: { check: 'daily' },
        refs: {
          QQQ: {
            assetId: 'qqq',
            mint: QQQ_MINT,
            decimals: 8,
            coingeckoId: 'nasdaq-xstock',
            price: {
              mode: 'coingecko_token',
              coingeckoId: 'nasdaq-xstock',
              mint: null,
              pinnedAt: '2026-11-30T12:00:00.000Z',
            },
          },
        },
      });
      const tokenStep = async (at: string) =>
        tokenRunner.step(await store.getRun(run.id), new Date(at));
      const log = async () =>
        (await store.events(run.id, 'tokens-owner')).reverse();
      // FakeMarket quotes by asset id.
      dated.series.qqq = dated.series['nasdaq-xstock'];

      // Tuesday 2026-12-01: Monday's close is due, the feed is still on Friday's.
      dated.lastSession = Date.parse('2026-11-27');
      await tokenStep('2026-12-01T15:00:00Z');
      let row = await store.getRun(run.id, 'tokens-owner');
      expect(row.holdReasons).toEqual([
        'Waiting for fresh prices: prices out of date since 15:00 UTC',
      ]);
      expect(row.book!.positions).toEqual({});
      expect((await log()).map((e) => e.type)).toEqual(['created', 'hold']);

      dated.lastSession = Date.parse('2026-11-30');
      await tokenStep('2026-12-01T15:15:00Z');
      row = await store.getRun(run.id, 'tokens-owner');
      expect(row.status).toBe('running');
      expect(Object.keys(row.book!.positions)).toEqual(['QQQ']);
      const inputs = {
        at: '2026-12-01T15:15:00.000Z',
        priceMode: 'coingecko_token',
        prices: [
          {
            asset: 'QQQ',
            role: 'asset',
            source: 'coingecko_token',
            coingeckoId: 'nasdaq-xstock',
            mint: null,
            sessions: 300,
            lastSession: '2026-11-30',
            lastClose: 549.5,
          },
          expect.objectContaining({ role: 'index', lastSession: '2026-11-30' }),
        ],
      };
      expect(row.book!.lastDecisionInputs).toEqual(inputs);
      const decision = (await log()).find((e) => e.type === 'decision');
      expect(decision!.payload.inputs).toEqual(inputs);
    });
  },
);
