import { TokensService } from '../tokens/tokens.service';
import { CoinGeckoClient } from '../coingecko/coingecko.client';
import type { Server } from 'node:http';
import { Global, Module, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { SessionRequest } from '../auth/current-session.decorator';
import { APP_ENV, DRIZZLE } from '../config/constants';
import { ScheduledJobs } from '../common/jobs/scheduled-jobs';
import { HoldersModule } from './holders.module';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from '../database/schema';
import { HoldersRepository } from './holders.repository';

const url = process.env.MCP_TEST_POSTGRES_URL;
const live = url ? describe : describe.skip;
live('holder cache in disposable PostgreSQL', () => {
  let client: ReturnType<typeof postgres>;
  let repo: HoldersRepository;
  let database: ReturnType<typeof drizzle<typeof schema>>;
  const mint = randomBytes(25)
    .toString('hex')
    .replaceAll('0', '1')
    .slice(0, 40);
  beforeAll(async () => {
    if (
      !url ||
      !/^postgres(?:ql)?:\/\/(?:[^@/]+@)?(?:localhost|127\.0\.0\.1):\d+\/oren_mcp_test(?:\?|$)/.test(
        url,
      )
    )
      throw new Error('Expected local oren_mcp_test');
    client = postgres(url, { max: 5 });
    const db = drizzle(client, { schema });
    database = db;
    await migrate(db, { migrationsFolder: resolve('lib/db/migrations') });
    repo = new HoldersRepository(db);
  });
  afterAll(async () => {
    await client?.end();
  });

  it('allows one concurrent refresh, records failure and recovers after expiry', async () => {
    const claims = await Promise.all(
      Array.from({ length: 10 }, () => repo.claim(mint, 'info')),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
    await repo.finish(mint, 'info', 1, true);
    expect(await repo.degraded(mint)).toBe(true);
    expect(await repo.claim(mint, 'info')).toBe(false);
    await client`update holder_jobs set next_at=now() where mint=${mint}`;
    expect(await repo.claim(mint, 'info')).toBe(true);
    await repo.finish(mint, 'info', 1);
    expect(await repo.degraded(mint)).toBe(false);
  });
  it('preserves the distribution across overlapping chart and token writes', async () => {
    const day = '2026-12-10';
    await repo.saveChart(mint, [{ day, count: 1 }]);
    await repo.saveChart(mint, [{ day, count: 4 }], '30');
    expect(await repo.history(mint, day)).toMatchObject([{ holderCount: 4 }]);
    await repo.saveInfo(mint, day, {
      count: 10,
      top10Pct: 50,
      rank11to20Pct: 20,
      rank21to40Pct: 20,
      restPct: 10,
      updatedAt: new Date(day),
    });
    await repo.saveChart(mint, [{ day, count: 2 }]);
    expect(await repo.history(mint, day)).toMatchObject([
      { holderCount: 10, top10Pct: 50, source: 'token_info' },
    ]);
  });
  it('retains only aggregate observations and never treats unreviewed wallets as investors', async () => {
    const day = '2001-01-01';
    await repo.remember(mint, mint, 'TESTx');
    await repo.saveRanks(mint, day, {
      last_updated_at: new Date(day),
      holders: [
        { address: mint, rank: 1, amount: '1.02', percentage: 5, label: null },
      ],
    });
    await repo.signals(mint, day);
    expect(await repo.observations(mint)).toMatchObject([
      { count: null, whaleNetFlowPct: null },
    ]);
    expect(await repo.ranks(mint, day)).toMatchObject([
      { class: 'unknown', amount: '1.02' },
    ]);
    await repo.prune();
    expect(await repo.ranks(mint, day)).toHaveLength(0);
    expect(await repo.observations(mint)).toHaveLength(1);
  });

  it('gives every signed-in user cached aggregates and only the session tester the redacted wallet ranking', async () => {
    const day = new Date().toISOString().slice(0, 10);
    await repo.remember('fixture', mint, 'TESTx');
    await repo.saveInfo(mint, day, {
      count: 17,
      updatedAt: new Date(),
      top10Pct: undefined,
      rank11to20Pct: undefined,
      rank21to40Pct: undefined,
      restPct: undefined,
    });
    await repo.saveRanks(mint, day, {
      last_updated_at: new Date(),
      holders: [
        {
          address: mint,
          rank: 1,
          label: null,
          amount: '999.25',
          percentage: 12,
        },
      ],
    });
    @Global()
    @Module({
      providers: [
        { provide: DRIZZLE, useValue: database },
        {
          provide: APP_ENV,
          useValue: {
            STRATEGY_USERS: ['tester'],
            STRATEGY_PAPER_ENABLED: true,
            COINGECKO_API_KEY: 'fixture',
          },
        },
        ScheduledJobs,
      ],
      exports: [APP_ENV, DRIZZLE, ScheduledJobs],
    })
    class FixtureModule {}
    const module = await Test.createTestingModule({
      imports: [FixtureModule, HoldersModule],
    })
      .overrideProvider(TokensService)
      .useValue({ getVariants: () => Promise.reject(new Error('offline')) })
      .overrideProvider(CoinGeckoClient)
      .useValue({ configured: true })
      .compile();
    const app: INestApplication<Server> = module.createNestApplication();
    app.useGlobalGuards({
      canActivate(ctx) {
        const req = ctx.switchToHttp().getRequest<SessionRequest>();
        req.session = {
          userId:
            req.headers.authorization === 'Bearer tester' ? 'tester' : 'other',
          token: 'fixture',
        };
        return true;
      },
    });
    await app.init();
    try {
      const server = app.getHttpServer();
      // A non-tester (the query string never picks the user) sees aggregates
      // but no reviewed wallet ranking or investor flow.
      const publicCard = await request(server)
        .get('/me/stocks/fixture/holders?userId=tester')
        .expect(200);
      expect(publicCard.body).toMatchObject({
        available: true,
        holderCount: 17,
        holders: [],
        flow: null,
      });
      expect(publicCard.text).not.toContain('solscan');
      const response = await request(server)
        .get('/me/stocks/fixture/holders')
        .set('Authorization', 'Bearer tester')
        .expect(200);
      expect(response.body).toMatchObject({
        dataQuality: 'stale',
        holderCount: 17,
        holders: [{ short: mint.slice(0, 4) + '…' + mint.slice(-4) }],
      });
      expect(response.text).not.toContain('999.25');
    } finally {
      await app.close();
    }
  });
});
