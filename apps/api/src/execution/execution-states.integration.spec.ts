import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { IllegalTransitionError } from '../common/state/transition';
import type { Database } from '../database/database.provider';
import * as schema from '../database/schema';
import { ApprovalRepository } from './approval.repository';
import { ExecutionRepository } from './execution.repository';
import { LimitOrderRepository } from './limit-order.repository';

const url = process.env.MCP_TEST_POSTGRES_URL;
const describeDatabase = url ? describe : describe.skip;

describeDatabase('execution state transitions in real Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let db: Database;
  let executions: ExecutionRepository;
  let approvals: ApprovalRepository;
  let orders: LimitOrderRepository;

  beforeAll(async () => {
    if (
      !url ||
      !/^postgres(?:ql)?:\/\/(?:[^@/]+@)?(?:localhost|127\.0\.0\.1):\d+\/oren_mcp_test(?:\?|$)/.test(
        url,
      )
    )
      throw new Error('Requires the local oren_mcp_test database');
    client = postgres(url, { max: 10 });
    db = drizzle(client, { schema });
    await migrate(db, {
      migrationsFolder: resolve(process.cwd(), 'lib/db/migrations'),
    });
    executions = new ExecutionRepository(db);
    approvals = new ApprovalRepository(db);
    orders = new LimitOrderRepository(db);
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  const wallet = () => `wallet-${randomUUID()}`;

  async function preparedSwap(owner: string) {
    return executions.insert({
      walletAddress: owner,
      type: 'stock_purchase',
      status: 'awaiting_signature',
      quoteId: `quote-${randomUUID()}`,
      preparedTransaction: 'unsigned-bytes',
    });
  }

  it('lets exactly one of two racing settlements win, and never regresses it', async () => {
    const owner = wallet();
    const row = await preparedSwap(owner);
    const signature = `sig-${randomUUID()}`;
    expect(
      await executions.submitAndEnqueue({
        executionId: row.id,
        walletAddress: owner,
        transactionSignature: signature,
      }),
    ).not.toBeNull();

    const [confirmed, failed] = await Promise.all([
      executions.transitionStatus(row.id, 'confirmed'),
      executions.transitionStatus(row.id, 'failed'),
    ]);
    expect([confirmed, failed].filter(Boolean)).toHaveLength(1);
    const winner = (confirmed ?? failed)!.status; // exactly one is non-null above

    // A late writer cannot move a final row back.
    expect(await executions.transitionStatus(row.id, 'submitted')).toBeNull();
    expect(
      await executions.submitAndEnqueue({
        executionId: row.id,
        walletAddress: owner,
        transactionSignature: signature,
      }),
    ).toBeNull();
    expect((await executions.findById(row.id))?.status).toBe(winner);
  });

  it('re-confirms a submitted swap only with the same signature', async () => {
    const owner = wallet();
    const row = await preparedSwap(owner);
    const submit = (transactionSignature: string) =>
      executions.submitAndEnqueue({
        executionId: row.id,
        walletAddress: owner,
        transactionSignature,
      });
    const signature = `sig-${randomUUID()}`;
    expect((await submit(signature))?.status).toBe('submitted');
    expect((await submit(signature))?.id).toBe(row.id);
    expect(await submit(`sig-${randomUUID()}`)).toBeNull();
    expect(
      await executions.submitAndEnqueue({
        executionId: row.id,
        walletAddress: wallet(),
        transactionSignature: signature,
      }),
    ).toBeNull();
  });

  it('finds the prepared swap by quote for its own wallet only', async () => {
    const owner = wallet();
    const row = await preparedSwap(owner);
    expect(
      (await executions.findPreparedByQuote(row.quoteId!, owner))
        ?.preparedTransaction,
    ).toBe('unsigned-bytes');
    expect(
      await executions.findPreparedByQuote(row.quoteId!, wallet()),
    ).toBeNull();
  });

  it('claims an approval once under concurrency and keeps final states final', async () => {
    const owner = wallet();
    const approval = await approvals.create({
      userId: 'user',
      wallet: owner,
      walletId: 'privy-wallet',
      kind: 'swap',
      referenceId: randomUUID(),
      executionId: randomUUID(),
      transaction: 'unsigned',
      details: {},
      feeLamports: '5000',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const claims = await Promise.all([
      approvals.claim(approval.id),
      approvals.claim(approval.id),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);

    await expect(
      approvals.transition(approval.id, 'confirmed', { from: ['signing'] }),
    ).rejects.toBeInstanceOf(IllegalTransitionError);
    expect(
      await approvals.transition(approval.id, 'signed', {
        set: { signedTransaction: 'signed', signature: 'sig' },
      }),
    ).toMatchObject({ status: 'signed', signedTransaction: 'signed' });
    expect((await approvals.transition(approval.id, 'confirmed'))?.status).toBe(
      'confirmed',
    );
    expect(await approvals.transition(approval.id, 'failed')).toBeUndefined();
    expect((await approvals.get(approval.id))?.status).toBe('confirmed');
  });

  it('rejects a status outside the constraint at the database', async () => {
    await expect(
      db.insert(schema.tradeApprovals).values({
        userId: 'user',
        wallet: wallet(),
        walletId: 'privy-wallet',
        kind: 'swap',
        referenceId: randomUUID(),
        executionId: randomUUID(),
        transaction: 'unsigned',
        details: {},
        feeLamports: '5000',
        expiresAt: new Date(Date.now() + 60_000),
        status: 'broadcast' as 'prepared', // deliberately invalid
      }),
    ).rejects.toThrow();
  });

  it('does not reopen a cancelled limit order', async () => {
    const owner = wallet();
    const orderKey = `order-${randomUUID()}`;
    const order = {
      walletAddress: owner,
      orderKey,
      side: 'buy' as const,
      inputMint: 'usdc',
      outputMint: 'stock',
      makingAmount: 10,
      takingAmount: 0.05,
      limitPriceUsd: 200,
      status: 'open' as const,
      openSignature: 'open-sig',
    };
    await orders.upsert(order);
    expect(
      (
        await orders.updateStatus(
          orderKey,
          { status: 'cancelled', closeSignature: 'close-sig' },
          owner,
        )
      )?.status,
    ).toBe('cancelled');
    expect(
      await orders.updateStatus(orderKey, { status: 'filled' }, owner),
    ).toBeNull();
    expect((await orders.upsert(order)).status).toBe('cancelled');
    expect((await orders.findByOrderKey(orderKey))?.status).toBe('cancelled');
  });
});
