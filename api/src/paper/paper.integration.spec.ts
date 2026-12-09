import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import request from 'supertest';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { SessionGuard } from '../auth/session.guard';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureHttp } from '../common/http/configure-http';
import { APP_ENV, DRIZZLE } from '../config/constants';
import * as schema from '../database/schema';
import { TokensService } from '../tokens/tokens.service';
import { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import { PaperController } from './paper.controller';
import { MarketBenchmarkReport } from './market-benchmark.report';
import { MarketBenchmarkRepository } from './market-benchmark.repository';
import { MarketScanner } from './market-scan';
import { PaperRepository } from './paper.repository';
import { PaperService } from './paper.service';
import { MarketBenchmark } from './market-benchmark';
import { MarketService } from '../market/market.service';
import { PaperResearchAgent } from './paper-research';
import { PreviewBenchmark } from './preview-benchmark';
import type { AppEnv } from '../config/env.schema';
import { PAPER_QUOTES } from './quotes';
import { DAY, HOUR, decide, settle } from './strategy';
import type { MarketCandle } from '../../types/market';
import {
  STOCK_FEED_SOURCE,
  isNyseTradingDay,
  isStockSessionHour,
} from './market-data';

// HTTP tests inject two test identities. Keep the external identity SDK out of Jest.
jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  'paper HTTP workflow on isolated PostgreSQL',
  () => {
    let app: INestApplication<Server>,
      client: ReturnType<typeof postgres>,
      admin: ReturnType<typeof postgres>;
    let service: PaperService;
    const namespace = 'paper_test_' + randomUUID().replaceAll('-', '');
    const getQuote = jest.fn();
    const auth = {
      verifyToken: (header?: string) => {
        if (!header || !['Bearer alice', 'Bearer bob'].includes(header))
          throw new UnauthorizedException();
        return { userId: header.slice(7), token: header.slice(7) };
      },
    };
    const today = Math.floor(Date.now() / DAY) * DAY;
    let closes = [...Array<number>(20).fill(100), 110];
    const hourlyEnd = Math.floor(Date.now() / HOUR) * HOUR - HOUR;
    // The cohort reviews at a pinned regular-session time; epochs follow the real clock.
    const sessionTime = new Date('2026-11-25T15:30:00Z'); // Wednesday 10:30 ET
    const breakoutDay = Date.parse('2026-11-24T00:00:00Z');
    const tokens = {
      getStock: (id: string) => ({
        id,
        canonicalMarketSource: STOCK_FEED_SOURCE,
        variants: [{ mint: 'stock', tradable: true }],
      }),
      // Session-shaped stock candles up to the requested time. The latest
      // completed daily close (110) clears the prior 20 daily highs (100).
      getCanonicalCandles: (
        _asset: string,
        window: { interval: string; from: number; to: number },
      ) => {
        const step = window.interval === '1H' ? HOUR : DAY;
        const rows: MarketCandle[] = [];
        for (
          let t = Math.floor((window.from * 1000) / step) * step;
          t <= window.to * 1000;
          t += step
        ) {
          if (step === HOUR ? !isStockSessionHour(t) : !isNyseTradingDay(t))
            continue;
          const close = step === HOUR || t >= breakoutDay ? 110 : 100;
          rows.push({
            timestamp: new Date(t),
            open: close,
            high: close,
            low: close,
            close,
            volume: 1,
          });
        }
        return rows;
      },
      getOHLCV: (_asset: string, params?: { timeframe?: string }) =>
        closes.map((close, i) => ({
          timestamp: new Date(
            params?.timeframe === '1H'
              ? hourlyEnd + (i - 20) * HOUR
              : today + (i - 22) * DAY,
          ),
          open: close,
          high: close,
          low: close,
          close,
        })),
    };
    const makeDue = (id: string) =>
      client`update paper_runs set next_at = now() - interval '1 minute' where id=${id}`;
    beforeAll(async () => {
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
        throw new Error('Use a disposable local database');
      admin = postgres(url!);
      await admin.unsafe('create schema ' + namespace);
      // Production code compares rows stamped by Postgres defaults (`started_at`,
      // `next_at`) with the Node clock. Keep the schema's now() on the Node clock
      // so both sides agree whatever the test process's time is. Column
      // defaults created below bind to this function.
      const [{ dbMs }] =
        await admin`select extract(epoch from clock_timestamp()) * 1000 as "dbMs"`;
      const skewMs = Math.round(Date.now() - Number(dbMs));
      await admin.unsafe(
        `create function ${namespace}.now() returns timestamptz language sql stable as $$ select pg_catalog.now() + interval '${skewMs} milliseconds' $$`,
      );
      client = postgres(url!, {
        connection: { search_path: namespace + ', pg_catalog' },
      });
      await client.unsafe(
        readFileSync(
          resolve(__dirname, '../../lib/db/migrations/0038_paper_trading.sql'),
          'utf8',
        ),
      );
      await client.unsafe(
        readFileSync(
          resolve(
            __dirname,
            '../../lib/db/migrations/0039_paper_market_benchmark.sql',
          ),
          'utf8',
        ),
      );
      await client.unsafe(
        readFileSync(
          resolve(
            __dirname,
            '../../lib/db/migrations/0040_paper_ai_accounts.sql',
          ),
          'utf8',
        ),
      );
      await client`insert into paper_ai_accounts (account_id,state,epoch,next_at,rounds) values ('old','{"cash":"999","positions":{}}',1,now()+interval '48 hours','[{"epoch":0},{"epoch":1}]')`;
      await client.unsafe(
        readFileSync(
          resolve(
            __dirname,
            '../../lib/db/migrations/0041_paper_hourly_reviews.sql',
          ),
          'utf8',
        ),
      );
      const [migrated] =
        await client`select epoch, state, rounds, extract(epoch from next_at - started_at)/3600 as due_hour from paper_ai_accounts where account_id='old'`;
      expect(migrated).toMatchObject({
        epoch: 24,
        state: { cash: '999' },
        rounds: [
          { epoch: 0, method: 'daily-v1' },
          { epoch: 24, method: 'daily-v1' },
        ],
      });
      expect(Number(migrated.due_hour)).toBe(25);
      await client`delete from paper_ai_accounts where account_id='old'`;
      await client.unsafe(
        readFileSync(
          resolve(
            __dirname,
            '../../lib/db/migrations/0042_paper_switch_readings.sql',
          ),
          'utf8',
        ),
      );
      const module = await Test.createTestingModule({
        controllers: [PaperController],
        providers: [
          PaperService,
          PaperRepository,
          MarketBenchmark,
          MarketBenchmarkRepository,
          MarketBenchmarkReport,
          MarketScanner,
          {
            provide: MarketService,
            useValue: {
              listStocks: (page: number) => ({
                items: [
                  {
                    id: 'asset-' + page,
                    ticker: 'A' + page,
                    liquidity: 1_000_000 - page,
                    volume24h: page,
                    priceChange24h: page,
                  },
                ],
                pagination: { total: 2, hasMore: page < 2 },
              }),
            },
          },
          {
            provide: PaperResearchAgent,
            useValue: {
              review: jest.fn(() => ({
                version: 'setup-review-v1',
                model: 'test',
                rationale: 'Daily close above the prior highs.',
                selected: 'breakout-v1',
              })),
            },
          },
          { provide: PrivyWalletAuth, useValue: auth },
          { provide: APP_GUARD, useClass: SessionGuard },
          { provide: APP_ENV, useValue: { PAPER_TRADING_ENABLED: true } },
          { provide: DRIZZLE, useValue: drizzle(client, { schema }) },
          { provide: TokensService, useValue: tokens },
          {
            provide: StockCatalogRepository,
            useValue: { findByAssetIds: () => Promise.resolve([]) },
          },
          { provide: PAPER_QUOTES, useValue: { getQuote } },
        ],
      }).compile();
      const http = module.createNestApplication<NestExpressApplication>({
        bodyParser: false,
      });
      configureHttp(http, { CORS_ORIGIN: '*', MCP_OAUTH_ENABLED: 'false' });
      await http.init();
      app = http;
      service = app.get(PaperService);
    });
    it('runs the v2 cohort on one shared scan, archives the first cohort and preserves earlier studies', async () => {
      const markets = app.get(MarketBenchmark);
      markets.clock = () => sessionTime;
      const env = {
        DEPLOYMENT_ENV: 'preview',
        PREVIEW_PR_NUMBER: 142,
      } as AppEnv;
      const marketReport = app.get(MarketBenchmarkReport);
      const fixture = new PreviewBenchmark(env, service, markets, marketReport);
      const disabled = new PreviewBenchmark(
        { ...env, DEPLOYMENT_ENV: 'production' },
        service,
        markets,
        marketReport,
      );
      await disabled.poll();
      await expect(disabled.report()).rejects.toThrow();
      const original = await service.start(
        'fixture:paper:pr-142',
        'nvidia',
        'buy-hold-v1',
      );
      await client`insert into paper_market_accounts(policy,state) values ('breakout', '{"cash":"777","positions":{}}'::jsonb)`;
      await client`insert into paper_market_screens(epoch,universe) values (0,'[]'::jsonb)`;
      // A first-cohort account mid-run: it must be archived, never reviewed again.
      await client`insert into paper_ai_accounts (account_id,state,epoch,next_at,rounds) values ('trader-2','{"cash":"9977587820","positions":{}}',72,now()-interval '1 minute','[{"epoch":72,"equityRaw":"9977587820","observations":[{"asset":"take-two-interactive","filled":true}]}]')`;
      await client`insert into paper_ai_screens(epoch,universe) values (72,'[{"id":"old"}]'::jsonb)`;
      const agent = jest.mocked(app.get(PaperResearchAgent));
      agent.review.mockResolvedValueOnce({
        version: 'setup-review-v1',
        model: 'test',
        rationale: 'Extended after a gap.',
        selected: 'cash',
      });
      getQuote.mockImplementation(
        (p: {
          inputMint: string;
          outputMint: string;
          amount: string;
          slippageBps: number;
        }) => ({
          ...p,
          swapMode: 'ExactIn',
          inAmount: p.amount,
          outAmount: p.amount,
          otherAmountThreshold: String((BigInt(p.amount) * 995n) / 1000n),
          routePlan: [{}],
        }),
      );
      await Promise.all([fixture.poll(), fixture.poll()]);
      const report = await fixture.report();
      expect(report.experiment).toBe('five-ai-v3');
      expect(report.totalStartingUsdc).toBe(60000);
      expect(report.accounts.map((a) => a.accountId)).toEqual([
        'v3-rules',
        'v3-trader-1',
        'v3-trader-2',
        'v3-trader-3',
        'v3-trader-4',
        'v3-trader-5',
      ]);
      expect(report.accounts.map((a) => a.policy)).toEqual([
        'rules',
        'ai',
        'ai',
        'ai',
        'ai',
        'ai',
      ]);
      expect(report.archivedCohorts).toMatchObject([
        {
          experiment: 'five-ai-v1',
          accounts: [
            { accountId: 'trader-2', netPnlUsdc: -22.41218, fills: 1 },
          ],
        },
        { experiment: 'five-ai-v2', accounts: [] },
      ]);
      // QQQ is above its 50-day average and both assets trend up, so the switch is on.
      expect(
        report.accounts.every((a) => a.rounds[0].marketSwitch === 'on'),
      ).toBe(true);
      // The scan stores its reading once; every account's round carries it.
      expect(report.accounts[0].rounds[0].switchReading).toMatchObject({
        indexAverageDays: 50,
        breadthPct: 100,
        on: true,
      });
      expect(
        (
          await client`select market from paper_ai_screens where epoch >= 400000`
        )[0].market,
      ).toEqual(report.accounts[0].rounds[0].switchReading);
      expect(
        (
          await client`select epoch, jsonb_array_length(rounds) as n from paper_ai_accounts where account_id='trader-2'`
        )[0],
      ).toMatchObject({ epoch: 72, n: 1 });
      // One scan for the hour, shared by all six accounts; the first cohort's screen blocks are not coverage.
      expect(report.coverage).toHaveLength(1);
      expect(report.coverage[0].count).toBe(2);
      expect(
        (await service.activity('fixture:paper:pr-142', original.id)).run
          .active,
      ).toBe(false);
      expect(report.archivedMixed).toMatchObject([
        { policy: 'breakout', book: { cash: '777' } },
      ]);
      // Five AI accounts review both setups; the rules baseline makes no model call.
      expect(agent.review.mock.calls).toHaveLength(10);
      for (const [evidence] of agent.review.mock.calls) {
        expect(evidence).toMatchObject({
          timeframe: 'daily',
          entryRules: ['breakout-v1'],
          hourly: [],
        });
        expect(JSON.stringify(evidence)).not.toContain('asset-');
        // Both scanned assets are above trend; QQQ is read through the same candle mock.
        expect(evidence.market).toMatchObject({
          index: { aboveTrend: true },
          breadthPct: 100,
          setups: 2,
        });
      }
      expect(report.accounts.every((a) => a.rounds.length === 1)).toBe(true);
      const full = report.accounts.filter(
        (a) => Object.keys(a.book.positions).length === 2,
      );
      expect(full).toHaveLength(5);
      for (const a of full) {
        // Two entries of a tenth of 10,000 USDC equity, plus 0.01 USDC each.
        expect(a.book.cash).toBe('7999980000');
        expect(
          a.rounds[0].observations.every(
            (o) =>
              o.filled && o.roundTripBps === 1 && o.analysis?.entryRules.length,
          ),
        ).toBe(true);
      }
      const skipped = report.accounts.find(
        (a) => Object.keys(a.book.positions).length === 1,
      )!;
      expect(skipped.policy).toBe('ai');
      expect(skipped.book.cash).toBe('8999990000');
      await new PreviewBenchmark(env, service, markets, marketReport).poll();
      expect((await fixture.report()).accounts).toEqual(report.accounts);
      const advance = async (hour: number) => {
        await client`update paper_ai_accounts set started_at=now()-make_interval(hours => ${hour}::int), next_at=now() where account_id like 'v3-%'`;
        await fixture.poll();
      };
      await advance(1);
      // Same daily candle: holdings take guard checks only, and the earlier skip is reused.
      expect(agent.review.mock.calls).toHaveLength(10);
      const repeated = (await fixture.report()).accounts.find(
        (a) => a.accountId === full[0].accountId,
      )!;
      expect(repeated.book.cash).toBe(full[0].book.cash);
      expect(Object.keys(repeated.book.positions)).toEqual(
        Object.keys(full[0].book.positions),
      );
      expect(
        repeated.rounds
          .at(-1)
          ?.observations.every((o) => o.repeatedBar && !o.filled),
      ).toBe(true);
      const again = (await fixture.report()).accounts.find(
        (a) => a.accountId === skipped.accountId,
      )!;
      expect(
        again.rounds.at(-1)?.observations.find((o) => !o.filled && !o.mark),
      ).toMatchObject({ repeatedBar: true, signal: 'hold' });
      // Past the 240-hour deadline: every account takes its terminal mark.
      await client`update paper_ai_accounts set started_at=started_at-interval '11 days',next_at=now() where account_id like 'v3-%'`;
      await fixture.poll();
      expect(
        (await fixture.report()).accounts.every(
          (a) =>
            a.status === 'ended' &&
            a.rounds.at(-1)?.observations.every((o) => !o.filled),
        ),
      ).toBe(true);
      expect(agent.review.mock.calls).toHaveLength(10);
    });
    afterAll(async () => {
      await app?.close();
      await client?.end();
      if (admin) {
        await admin.unsafe('drop schema if exists ' + namespace + ' cascade');
        await admin.end();
      }
    });
    it('owns each book, serializes duplicate starts and polls, replays both legs, and fences paused claims', async () => {
      const api = request(app.getHttpServer());
      const path = '/api/me/paper-runs';
      const body = { assetId: 'nvidia', strategy: 'breakout-v1' };
      await api.post(path).send(body).expect(401);
      await api
        .post(path)
        .set('Authorization', 'Bearer alice')
        .send({ ...body, ownerId: 'bob' })
        .expect(400);
      const runs = await Promise.all(
        [1, 2].map(() =>
          api
            .post(path)
            .set('Authorization', 'Bearer alice')
            .send(body)
            .expect(201),
        ),
      );
      const [first, repeated] = runs.map(
        (response) => response.body as { id: string },
      );
      expect(first.id).toBe(repeated.id);
      const id = first.id;
      const detail = path + '/' + id;
      const read = async () => {
        const response = await api
          .get(detail)
          .set('Authorization', 'Bearer alice')
          .expect(200);
        return response.body as Awaited<ReturnType<PaperService['activity']>>;
      };
      await api.get(detail).set('Authorization', 'Bearer bob').expect(404);
      await api
        .put(detail + '/active')
        .set('Authorization', 'Bearer bob')
        .send({ active: false })
        .expect(404);
      const quote = (p: {
        inputMint: string;
        outputMint: string;
        amount: string;
        slippageBps: number;
      }) => ({
        ...p,
        swapMode: 'ExactIn',
        inAmount: p.amount,
        outAmount: p.inputMint === 'stock' ? '1100000000' : '1000000',
        otherAmountThreshold: p.inputMint === 'stock' ? '1094500000' : '995000',
        routePlan: [{}],
      });
      getQuote.mockImplementation(quote);
      await makeDue(id);
      await Promise.all([service.tick(), service.tick()]);
      const bought = await read();
      expect(bought.events).toHaveLength(1);
      expect(bought.run.book).toEqual({
        cash: '8999990000',
        // The quoted 1,000,000 units less the 1 bp allowance.
        position: '999900',
      });
      const evidence = bought.events[0].evidence;
      expect(decide(evidence.strategy, evidence.rows, evidence.before)).toBe(
        'buy',
      );
      const boughtBook = settle(
        evidence.before,
        evidence.signal,
        evidence.terms,
      ).book;
      expect(settle(boughtBook, 'hold', evidence.exitMark)).toEqual(
        evidence.result,
      );
      closes.push(80);
      await makeDue(id);
      let started!: () => void, release!: () => void;
      const waiting = new Promise<void>((resolve) => {
        started = resolve;
      });
      const paused = new Promise<void>((resolve) => {
        release = resolve;
      });
      getQuote.mockImplementationOnce(
        async (p: Parameters<typeof quote>[0]) => {
          started();
          await paused;
          return quote(p);
        },
      );
      const inFlight = service.tick();
      await Promise.race([
        waiting,
        inFlight.then(() => {
          throw new Error('Due run finished before requesting its exit quote');
        }),
      ]);
      await api
        .put(detail + '/active')
        .set('Authorization', 'Bearer alice')
        .send({ active: false })
        .expect(200);
      release();
      await inFlight;
      expect((await read()).run.book).toEqual(bought.run.book);
      await api
        .put(detail + '/active')
        .set('Authorization', 'Bearer alice')
        .send({ active: true })
        .expect(200);
      await service.tick();
      const sold = await read();
      expect(sold.events.map((e) => e.evidence.signal)).toEqual([
        'sell',
        'buy',
      ]);
      // 1,100 USDC quoted, less 1 bp and the 0.01 USDC fee.
      expect(sold.run.book).toEqual({ cash: '10099870000', position: '0' });
      expect(sold.performance.netPnlUsdcRaw).toBe('99870000');
      await makeDue(id);
      await service.tick();
      expect((await read()).events).toHaveLength(2);
    });
    it('shares the active-run quota across starts and resumes while keeping paused history', async () => {
      const owner = 'quota-test';
      const starts = await Promise.allSettled(
        Array.from({ length: 13 }, (_, i) =>
          service.start(owner, 'stock-' + i, 'breakout-v1'),
        ),
      );
      expect(starts.filter((r) => r.status === 'rejected')).toHaveLength(1);
      const [first] = await service.list(owner);
      await service.setActive(owner, first.id, false);
      await service.start(owner, 'replacement', 'breakout-v1');
      await expect(service.setActive(owner, first.id, true)).rejects.toThrow(
        '12 active runs',
      );
      const runs = await service.list(owner);
      expect(runs.filter((run) => run.active)).toHaveLength(12);
      expect(runs.find((run) => run.id === first.id)?.active).toBe(false);
      await client`update paper_runs set active=false where owner_id=${owner}`;
    });
    it('records a missing exit route and preserves the original cash', async () => {
      closes = [...Array<number>(20).fill(100), 110];
      getQuote
        .mockImplementationOnce(
          (p: {
            inputMint: string;
            outputMint: string;
            amount: string;
            slippageBps: number;
          }) => ({
            ...p,
            swapMode: 'ExactIn',
            inAmount: p.amount,
            outAmount: '1000000',
            otherAmountThreshold: '995000',
            routePlan: [{}],
          }),
        )
        .mockRejectedValueOnce(new Error('unavailable'));
      const run = await service.start('bob', 'nvidia', 'breakout-v1');
      await makeDue(run.id);
      await service.tick();
      const result = await service.activity('bob', run.id);
      expect(result.run.lastError).toBe('route_or_fill_unavailable');
      expect(result.run.book).toEqual({ cash: '10000000000', position: '0' });
      expect(result.events).toHaveLength(1);
    });
  },
);
