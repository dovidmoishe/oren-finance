import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from '../../database/database.provider';
import { agentRuns, agentThreads } from '../../database/schema';
import { TokenUsageRepository } from './token-usage.repository';

const url = process.env.MCP_TEST_POSTGRES_URL;
const databaseSuite = url ? describe : describe.skip;

databaseSuite('token usage per account in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let db: Database;
  // A day of its own, so runs other tests record never fall in the range.
  const start = new Date('2031-03-04T00:00:00Z');
  const end = new Date('2031-03-05T00:00:00Z');
  const at = (hour: number) => new Date(start.getTime() + hour * 3_600_000);
  const usage = (input: number, output: number, costUsd: number | null) => ({
    inputTokens: input,
    outputTokens: output,
    cachedInputTokens: 10,
    reasoningTokens: 5,
    costUsd,
  });

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !['localhost', '127.0.0.1'].includes(target.hostname) ||
      target.pathname !== '/oren_mcp_test'
    )
      throw new Error(
        'Token usage tests require the disposable local oren_mcp_test database',
      );
    client = postgres(url!, { max: 2 });
    db = drizzle(client);
    await migrate(db, { migrationsFolder: resolve('lib/db/migrations') });
    // Leftovers from an earlier run of this file only.
    await db.delete(agentRuns).where(like(agentRuns.id, 'usage-test-%'));
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  it('adds up each account across chat and strategy runs, and keeps unknown cost unknown', async () => {
    const user = `did:privy:${randomUUID()}`;
    const signedIn = await db
      .insert(agentThreads)
      .values({ walletAddress: 'WalletSignedIn111' })
      .returning();
    const walletOnly = await db
      .insert(agentThreads)
      .values({ walletAddress: 'WalletOnly2222' })
      .returning();
    const run = (
      id: string,
      values: Partial<typeof agentRuns.$inferInsert>,
    ) => ({
      id: `usage-test-${id}`,
      kind: 'chat',
      model: 'cencori/gpt-5.5',
      status: 'done' as const,
      stopReason: 'end_turn',
      startedAt: at(1),
      endedAt: at(4),
      ...values,
    });
    await db.insert(agentRuns).values([
      run('chat-1', {
        ownerId: user,
        meta: { threadId: signedIn[0].id },
        usage: usage(1000, 200, 0.01),
        startedAt: at(2),
      }),
      run('author-1', {
        kind: 'strategy_author',
        ownerId: user,
        model: 'cencori/claude-opus-5-5',
        usage: usage(5000, 800, 0.05),
        startedAt: at(3),
      }),
      // A wallet chatting without a session: no owner, known by its thread.
      run('chat-2', {
        meta: { threadId: walletOnly[0].id },
        model: 'openai/gpt-5.4-mini',
        usage: usage(300, 50, null),
      }),
      // Neither owner nor thread: counted in totals, not as an account.
      run('smoke', { kind: 'smoke', usage: usage(40, 4, 0.001) }),
      // Still running: no usage recorded yet.
      run('running', {
        ownerId: user,
        status: 'running',
        stopReason: null,
        endedAt: null,
        usage: null,
      }),
      // Outside the range.
      run('yesterday', {
        ownerId: user,
        usage: usage(9999, 9999, 1),
        startedAt: new Date(start.getTime() - 1),
      }),
    ]);

    const report = await new TokenUsageRepository(db).report(start, end, 1);

    expect(report.rows).toEqual([
      {
        userId: user,
        wallet: 'WalletSignedIn111',
        runs: 2,
        chatRuns: 1,
        inputTokens: 6000,
        outputTokens: 1000,
        cachedInputTokens: 20,
        reasoningTokens: 10,
        costUsd: 0.06,
        lastRunAt: at(3).toISOString(),
      },
      {
        userId: null,
        wallet: 'WalletOnly2222',
        runs: 1,
        chatRuns: 1,
        inputTokens: 300,
        outputTokens: 50,
        cachedInputTokens: 10,
        reasoningTokens: 5,
        costUsd: null,
        lastRunAt: at(1).toISOString(),
      },
    ]);
    expect(report.totals).toEqual({
      accounts: 2,
      unattributedRuns: 1,
      runs: 4,
      inputTokens: 6340,
      outputTokens: 1054,
      cachedInputTokens: 40,
      reasoningTokens: 20,
      costUsd: null,
    });
    expect(
      report.models.map(({ model, inputTokens, costUsd }) => ({
        model,
        inputTokens,
        costUsd,
      })),
    ).toEqual([
      { model: 'cencori/claude-opus-5-5', inputTokens: 5000, costUsd: 0.05 },
      { model: 'cencori/gpt-5.5', inputTokens: 1040, costUsd: 0.011 },
      { model: 'openai/gpt-5.4-mini', inputTokens: 300, costUsd: null },
    ]);
    expect(report.hasNext).toBe(false);
  });
});
