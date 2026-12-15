import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from '../database/database.provider';
import {
  mcpApiTradeAuthorizations,
  mcpApiTradeGrants,
  mcpDelegatedExecutions,
  mcpTradeIntents,
} from '../database/schema';
import { ApiTradeRepository } from './api-trade.repository';
import { ApiTradeLedger, landedWithError } from './api-trade-ledger';

// Long after any blockhash lifetime by the wall clock.
const LONG_AGO_MS = 60 * 60_000;

describe('landedWithError', () => {
  it('needs a landed error; absence never counts, however old', () => {
    expect(landedWithError({ confirmationStatus: 'confirmed', err: {} })).toBe(
      true,
    );
    expect(landedWithError({ confirmationStatus: 'processed', err: {} })).toBe(
      false,
    );
    expect(
      landedWithError({ confirmationStatus: 'finalized', err: null }),
    ).toBe(false);
    expect(landedWithError(null)).toBe(false);
  });
});

const url = process.env.MCP_TEST_POSTGRES_URL;
const describeDatabase = url ? describe : describe.skip;

describeDatabase('API trade ledger in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let db: Database;

  beforeAll(async () => {
    if (
      !url ||
      !/^postgres(?:ql)?:\/\/(?:[^@/]+@)?(?:localhost|127\.0\.0\.1):\d+\/oren_mcp_test(?:\?|$)/.test(
        url,
      )
    )
      throw new Error(
        'MCP_TEST_POSTGRES_URL must target the local oren_mcp_test database',
      );
    client = postgres(url, { max: 5 });
    db = drizzle(client) as unknown as Database; // same driver; schema map unused here
    await migrate(db, {
      migrationsFolder: resolve(process.cwd(), 'lib/db/migrations'),
    });
  }, 90_000);

  afterAll(async () => {
    await client?.end({ timeout: 5 });
  });

  function canonical(transaction: string, sponsored = false) {
    return Buffer.from(
      JSON.stringify({
        body: {
          method: sponsored ? 'signAndSendTransaction' : 'signTransaction',
          params: { transaction },
        },
      }),
    ).toString('base64');
  }

  async function authorization(
    grantId: string,
    gate: {
      state: 'failed' | 'pending';
      signed: string | null;
      errorCode?: string;
    },
    options: { sponsored?: boolean; ageMs?: number } = {},
  ) {
    const [intent] = await db
      .insert(mcpTradeIntents)
      .values({
        grantId: `grant-${randomUUID()}`,
        clientId: 'client',
        userId: 'user',
        wallet: 'wallet',
        assetId: 'stock',
        ticker: 'STOCK',
        amountUsd: '5.000000',
        slippageBps: 50,
        expiresAt: new Date(Date.now() + 300_000),
      })
      .returning({ id: mcpTradeIntents.id });
    const executionId = randomUUID();
    await db.insert(mcpDelegatedExecutions).values({
      id: executionId,
      intentId: intent.id,
      idempotencyKey: 'key-0123456789abcdef',
      state: gate.state,
      unsignedTransaction: `unsigned-${executionId}`,
      privyRequest: {},
      requestExpiresAt: new Date(),
      signedTransaction: gate.signed,
      errorCode: gate.errorCode ?? null,
    });
    await db.insert(mcpApiTradeAuthorizations).values({
      intentId: intent.id,
      delegationId: grantId,
      executionId,
      idempotencyKey: 'key-0123456789abcdef',
      canonicalRequestBase64: canonical(
        `unsigned-${executionId}`,
        options.sponsored,
      ),
      amountUsd: '5.000000',
      createdAt: new Date(Date.now() - (options.ageMs ?? 0)),
    });
    return executionId;
  }

  it('frees only failures the API verified on chain itself', async () => {
    const grantId = randomUUID();
    await db.insert(mcpApiTradeGrants).values({
      id: grantId,
      userId: 'user',
      walletId: 'wallet-id',
      wallet: 'wallet',
      signerId: 'signer',
      policyId: 'policy',
      perTradeLimitUsd: '5.000000',
      dailyLimitUsd: '25.000000',
      maxSlippageBps: 50,
      allowSell: false,
      status: 'active',
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const landedError = await authorization(grantId, {
      state: 'failed',
      signed: 'signed-a',
    });
    // The gate expired it and it is absent from the chain for an hour, but a
    // stalled chain could still land it: never a candidate, never freed.
    const neverLanded = await authorization(
      grantId,
      { state: 'failed', signed: 'signed-b', errorCode: 'expired_unlanded' },
      { ageMs: LONG_AGO_MS },
    );
    // The gate says failed but kept no bytes: the API cannot verify it.
    await authorization(grantId, { state: 'failed', signed: null });
    // Sponsored: the signature cannot be bound to the bytes until it lands.
    await authorization(
      grantId,
      { state: 'failed', signed: 'signed-c' },
      { sponsored: true, ageMs: LONG_AGO_MS },
    );
    // Still in flight.
    await authorization(grantId, { state: 'pending', signed: 'signed-d' });

    const statuses: Record<string, unknown> = {
      [`sig-${landedError}`]: { confirmationStatus: 'finalized', err: {} },
      [`sig-${neverLanded}`]: null,
    };
    const rpc = {
      validateSigned: jest.fn((unsigned: string) =>
        unsigned.replace('unsigned-', 'sig-'),
      ),
      status: jest.fn((signature: string) =>
        Promise.resolve(statuses[signature] ?? null),
      ),
    };
    const ledger = new ApiTradeLedger(new ApiTradeRepository(db), rpc as never);
    expect(await new ApiTradeRepository(db).usage(db, grantId)).toBe(
      '25.000000',
    );
    await ledger.verifyFailures(grantId, 'wallet');
    // A second pass records nothing new and verifies nothing twice.
    await ledger.verifyFailures(grantId, 'wallet');
    // Only the landed error is freed; the never-landed bytes stay counted.
    expect(await new ApiTradeRepository(db).usage(db, grantId)).toBe(
      '20.000000',
    );
    expect(rpc.validateSigned).toHaveBeenCalledTimes(1);
  });

  it('keeps an authorization counted when the bytes do not match', async () => {
    const grantId = randomUUID();
    await db.insert(mcpApiTradeGrants).values({
      id: grantId,
      userId: 'user',
      walletId: 'wallet-id',
      wallet: 'wallet',
      signerId: 'signer',
      policyId: 'policy',
      perTradeLimitUsd: '5.000000',
      dailyLimitUsd: '25.000000',
      maxSlippageBps: 50,
      allowSell: false,
      status: 'active',
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await authorization(grantId, { state: 'failed', signed: 'other-bytes' });
    const ledger = new ApiTradeLedger(new ApiTradeRepository(db), {
      validateSigned: () => {
        throw new Error('Signed transaction does not match your approval');
      },
      status: jest.fn(),
    });
    await ledger.verifyFailures(grantId, 'wallet');
    expect(await new ApiTradeRepository(db).usage(db, grantId)).toBe(
      '5.000000',
    );
  });
});
