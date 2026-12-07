import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  formatRequestForAuthorizationSignature,
  generateAuthorizationSignature,
} from '@privy-io/node';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import type { Database } from '../database/database.provider';
import {
  mcpBudgetReservations,
  mcpConnections,
  mcpDelegatedExecutions,
  mcpTradeDelegations,
  mcpTradeIntents,
  signingControls,
} from '../database/schema';
import { reserveTradeBudget } from '../mcp-auth/trade-budget';
import { DelegationInactiveError, SigningHaltedError } from './gate-errors';
import { SIGNING_GRACE_MS } from './gate-reconciler';
import { SignerGateService } from './signer-gate.service';

jest.mock('@privy-io/node', () =>
  jest.requireActual<typeof import('../test/privy-authorization.mock')>(
    '../test/privy-authorization.mock',
  ),
);

const url = process.env.MCP_TEST_POSTGRES_URL;
const describeDatabase = url ? describe : describe.skip;

describeDatabase('signer gate state machine in Postgres', () => {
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
    client = postgres(url, { max: 10 });
    db = drizzle(client) as unknown as Database; // same driver; schema map unused here
    await migrate(db, {
      migrationsFolder: resolve(process.cwd(), 'lib/db/migrations'),
    });
  }, 90_000);

  afterAll(async () => {
    await setHalted(false);
    await client?.end({ timeout: 5 });
  });

  async function setHalted(halted: boolean) {
    await db
      .update(signingControls)
      .set({ delegatedSigningHalted: halted })
      .where(eq(signingControls.id, 1));
  }

  const apiKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const gateKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const der = (key: typeof apiKeys.privateKey) =>
    key.export({ format: 'der', type: 'pkcs8' }).toString('base64');

  /** One active delegation with a claimed intent, reservation and challenge. */
  async function fixture(options: { sponsored?: boolean } = {}) {
    const userId = `user-${randomUUID()}`;
    const walletId = `wallet-${randomUUID()}`;
    const wallet = `address-${randomUUID()}`;
    const grantId = `grant-${randomUUID()}`;
    const clientId = `client-${randomUUID()}`;
    const [delegation] = await db
      .insert(mcpTradeDelegations)
      .values({
        userId,
        walletId,
        wallet,
        status: 'active',
        signerId: 'signer-test',
        policyId: 'policy-test',
        policyHash: 'hash-test',
        policyTier: 1,
        perTradeLimitUsd: '10.000000',
        dailyLimitUsd: '10.000000',
        maxSlippageBps: 50,
        activatedAt: new Date(Date.now() - 60_000),
        expiresAt: new Date(Date.now() + 3_600_000),
      })
      .returning();
    await db.insert(mcpConnections).values({
      grantId,
      clientId,
      userId,
      walletId,
      wallet,
      scopes: 'oren.read oren.trade.execute',
      createdAt: new Date(Date.now() - 30_000),
    });
    const newIntent = async () => {
      const [intent] = await db
        .insert(mcpTradeIntents)
        .values({
          grantId,
          clientId,
          userId,
          wallet,
          assetId: 'stock',
          ticker: 'STOCK',
          side: 'buy',
          stockMint: 'stock-mint',
          amountUsd: '10.000000',
          maxInRaw: '10000000',
          minOutRaw: '1',
          slippageBps: 50,
          mode: 'delegated',
          delegationId: delegation.id,
          expiresAt: new Date(Date.now() + 300_000),
        })
        .returning();
      return intent;
    };
    const intent = await newIntent();
    const walletAuth = new PrivyWalletAuth('app-test');
    const executionId = randomUUID();
    const requestExpiresAt = new Date(Date.now() + 30_000);
    const privyRequest = walletAuth.signingRequest(
      walletId,
      'unsigned-transaction',
      executionId,
      requestExpiresAt,
      ...(options.sponsored ? [true] : []),
    );
    const idempotencyKey = `key-${randomUUID()}`.slice(0, 40);
    const reserve = (
      intentId: string,
      execution?: object,
      key = idempotencyKey,
    ) =>
      reserveTradeBudget(db, {
        delegationId: delegation.id,
        intentId,
        grantId,
        clientId,
        userId,
        walletId,
        wallet,
        idempotencyKey: key,
        rawInput: '10000000',
        ...(execution ? { execution: execution as never } : {}),
      });
    const reserved = await reserve(intent.id, {
      id: executionId,
      intentId: intent.id,
      idempotencyKey,
      unsignedTransaction: 'unsigned-transaction',
      privyRequest,
      requestExpiresAt,
      lastValidBlockHeight: 100,
    });
    expect(reserved.status).toBe('reserved');

    const rpc = {
      status: jest.fn().mockResolvedValue(null),
      broadcast: jest.fn().mockResolvedValue('chain-signature'),
      validateSigned: jest.fn().mockReturnValue(`sig-${executionId}`),
      blockhashValid: jest.fn().mockResolvedValue(true),
      verifySponsored: jest.fn().mockResolvedValue('verified'),
    };
    const signTransaction = jest
      .fn()
      .mockResolvedValue({ signed_transaction: 'signed-bytes' });
    const auth = {
      signingRequest: walletAuth.signingRequest.bind(walletAuth),
      sendSponsoredTransaction: jest.fn().mockResolvedValue({
        signature: `sponsored-${executionId}`,
        signedTransaction: undefined,
      }),
      findSponsoredTransaction: jest.fn().mockResolvedValue(undefined),
    };
    const gate = new SignerGateService(
      {
        enabled: true,
        appId: 'app-test',
        gasSponsorship: true,
        simulationPayer: 'payer',
        apiPublicKeyDerBase64: apiKeys.publicKey
          .export({ format: 'der', type: 'spki' })
          .toString('base64'),
        gatePrivateKeyDerBase64: der(gateKeys.privateKey),
      } as never,
      {
        db,
        rpc,
        auth,
        privy: { wallets: () => ({ solana: () => ({ signTransaction }) }) },
      } as never,
    );
    // Privy policy and wallet checks are network edges; the DB guards are real.
    const owned = jest
      .spyOn(
        gate as unknown as { ownedState(id: string): Promise<unknown> },
        'ownedState',
      )
      .mockImplementation(async () => ({
        intent: await row(mcpTradeIntents, intent.id),
        delegation,
        policy: { rules: [{ method: 'signAndSendTransaction' }] },
      }));
    const apiSignature = generateAuthorizationSignature({
      authorizationPrivateKey: der(apiKeys.privateKey),
      input: formatRequestForAuthorizationSignature(privyRequest),
    });
    return {
      gate,
      rpc,
      auth,
      owned,
      signTransaction,
      delegation,
      intent,
      executionId,
      apiSignature,
      newIntent,
      reserve,
      execution: () => row(mcpDelegatedExecutions, executionId),
      reservation: async () =>
        (
          await db
            .select()
            .from(mcpBudgetReservations)
            .where(eq(mcpBudgetReservations.intentId, intent.id))
        )[0],
      intentRow: () => row(mcpTradeIntents, intent.id),
      patch: (values: Partial<typeof mcpDelegatedExecutions.$inferInsert>) =>
        db
          .update(mcpDelegatedExecutions)
          .set(values)
          .where(eq(mcpDelegatedExecutions.id, executionId)),
    };
  }

  async function row<
    T extends typeof mcpDelegatedExecutions | typeof mcpTradeIntents,
  >(table: T, id: string): Promise<T['$inferSelect']> {
    const [found] = await db
      .select()
      .from(table as typeof mcpTradeIntents)
      .where(eq((table as typeof mcpTradeIntents).id, id));
    return found; // selected from `table` by its own id
  }

  it('signs, persists bytes, broadcasts and confirms once', async () => {
    const f = await fixture();
    const result = await f.gate.complete(f.executionId, f.apiSignature);
    expect(result).toMatchObject({ state: 'broadcast' });
    expect((await f.execution()).signedTransaction).toBe('signed-bytes');
    expect((await f.intentRow()).status).toBe('submitted');
    f.rpc.status.mockResolvedValue({
      confirmationStatus: 'confirmed',
      err: null,
    });
    await expect(f.gate.reconcile(f.executionId)).resolves.toMatchObject({
      state: 'confirmed',
    });
    expect((await f.reservation()).status).toBe('consumed');
    expect((await f.intentRow()).status).toBe('confirmed');
  });

  it('never regresses a confirmed execution when two reconciles race', async () => {
    const f = await fixture();
    await f.gate.complete(f.executionId, f.apiSignature);
    // Reconcile B saw no status yet and is rebroadcasting; A then confirms.
    let releaseBroadcast!: () => void;
    const broadcastStarted = new Promise<void>((started) => {
      f.rpc.broadcast.mockImplementationOnce(
        () =>
          new Promise((done) => {
            started();
            releaseBroadcast = () => done('chain-signature');
          }),
      );
    });
    f.rpc.status.mockResolvedValueOnce(null);
    const slow = f.gate.reconcile(f.executionId);
    await broadcastStarted;
    f.rpc.status.mockResolvedValue({
      confirmationStatus: 'finalized',
      err: null,
    });
    await expect(f.gate.reconcile(f.executionId)).resolves.toMatchObject({
      state: 'confirmed',
    });
    releaseBroadcast();
    await expect(slow).resolves.toMatchObject({ state: 'confirmed' });
    expect((await f.execution()).state).toBe('confirmed');
    expect((await f.intentRow()).status).toBe('confirmed');
    // A late chain-failure read cannot move it either.
    f.rpc.status.mockResolvedValue({
      confirmationStatus: 'finalized',
      err: { InstructionError: [0, 'Custom'] },
    });
    await f.gate.reconcile(f.executionId);
    expect((await f.execution()).state).toBe('confirmed');
    expect((await f.reservation()).status).toBe('consumed');
  });

  it('settles concurrent confirming reconciles exactly once', async () => {
    const f = await fixture();
    await f.gate.complete(f.executionId, f.apiSignature);
    f.rpc.status.mockResolvedValue({
      confirmationStatus: 'confirmed',
      err: null,
    });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => f.gate.reconcile(f.executionId)),
    );
    expect(results.every((result) => result.state === 'confirmed')).toBe(true);
    expect((await f.reservation()).status).toBe('consumed');
  });

  it('releases a stale unsponsored signing claim once its blockhash expired', async () => {
    const f = await fixture();
    // A crash after the claim: state signing, no bytes, request expired.
    await f.patch({
      state: 'signing',
      requestExpiresAt: new Date(Date.now() - 120_000),
      updatedAt: new Date(Date.now() - SIGNING_GRACE_MS - 1_000),
    });
    // Blockhash still valid: nothing can be proven yet, so nothing moves.
    await expect(f.gate.reconcile(f.executionId)).resolves.toMatchObject({
      state: 'signing',
    });
    expect((await f.execution()).state).toBe('signing');
    f.rpc.blockhashValid.mockResolvedValue(false);
    await expect(f.gate.reconcile(f.executionId)).resolves.toMatchObject({
      state: 'failed',
    });
    expect((await f.execution()).errorCode).toBe('signing_expired');
    expect((await f.reservation()).status).toBe('released');
    expect((await f.intentRow()).status).toBe('failed');
    // Released budget no longer counts: the full daily limit is free again.
    const next = await f.newIntent();
    await expect(
      f.reserve(next.id, undefined, `key-${randomUUID()}`.slice(0, 40)),
    ).resolves.toMatchObject({
      status: 'reserved',
    });
  });

  it('does not release a signing claim still inside its grace period', async () => {
    const f = await fixture();
    await f.patch({
      state: 'signing',
      requestExpiresAt: new Date(Date.now() - 1_000),
    });
    f.rpc.blockhashValid.mockResolvedValue(false);
    await f.gate.reconcile(f.executionId);
    expect((await f.execution()).state).toBe('signing');
    expect(f.rpc.blockhashValid).not.toHaveBeenCalled();
  });

  it('the sweep moves stale waiting executions without a caller', async () => {
    const f = await fixture();
    await f.patch({
      state: 'signing',
      requestExpiresAt: new Date(Date.now() - 120_000),
      updatedAt: new Date(Date.now() - SIGNING_GRACE_MS - 1_000),
    });
    f.rpc.blockhashValid.mockResolvedValue(false);
    for (let pass = 0; pass < 20; pass++) {
      await f.gate.sweep();
      if ((await f.execution()).state === 'failed') break;
    }
    expect((await f.execution()).state).toBe('failed');
  });

  it('moves a post-claim failure to pending with an error code, never signing', async () => {
    const f = await fixture();
    f.rpc.validateSigned.mockImplementation(() => {
      throw new Error('Signed transaction does not match your approval');
    });
    await expect(
      f.gate.complete(f.executionId, f.apiSignature),
    ).resolves.toMatchObject({ state: 'pending', reason: 'signing_rejected' });
    const execution = await f.execution();
    expect(execution.state).toBe('pending');
    expect(execution.errorCode).toBe('signing_rejected');
    expect(execution.signedTransaction).toBeNull();
    expect(f.rpc.broadcast).not.toHaveBeenCalled();
  });

  it('marks an unexpected post-claim error pending instead of leaving signing', async () => {
    const f = await fixture();
    f.rpc.broadcast.mockImplementation(() => {
      throw new Error('should not reach broadcast');
    });
    f.signTransaction.mockResolvedValue({ signed_transaction: null });
    f.rpc.validateSigned.mockReturnValue(null);
    // A null signature violates nothing in Privy's mock but fails the write.
    await expect(
      f.gate.complete(f.executionId, f.apiSignature),
    ).rejects.toThrow();
    const execution = await f.execution();
    expect(execution.state).toBe('pending');
    expect(execution.errorCode).toBe('signing_uncertain');
  });

  it('refuses to sign when the grant is revoked between the check and the claim', async () => {
    const f = await fixture();
    f.owned.mockImplementationOnce(async () => {
      const state = {
        intent: await row(mcpTradeIntents, f.intent.id),
        delegation: f.delegation,
        policy: { rules: [] },
      };
      // The owner revokes right after the checks passed.
      await db
        .update(mcpTradeDelegations)
        .set({ status: 'revoked', revokedAt: new Date() })
        .where(eq(mcpTradeDelegations.id, f.delegation.id));
      return state;
    });
    await expect(
      f.gate.complete(f.executionId, f.apiSignature),
    ).rejects.toBeInstanceOf(DelegationInactiveError);
    expect(f.signTransaction).not.toHaveBeenCalled();
    expect(f.auth.sendSponsoredTransaction).not.toHaveBeenCalled();
    expect((await f.execution()).state).toBe('challenged');
  });

  it('refuses to sign or challenge while signing is halted', async () => {
    const f = await fixture();
    await setHalted(true);
    try {
      await expect(
        f.gate.complete(f.executionId, f.apiSignature),
      ).rejects.toBeInstanceOf(SigningHaltedError);
      expect(f.signTransaction).not.toHaveBeenCalled();
      expect((await f.execution()).state).toBe('challenged');
      await expect(f.gate.signingHalted()).resolves.toBe(true);
    } finally {
      await setHalted(false);
    }
    await expect(
      f.gate.complete(f.executionId, f.apiSignature),
    ).resolves.toMatchObject({ state: 'broadcast' });
  });

  it('stores a sponsored broadcast that has a signature but no bytes yet', async () => {
    const f = await fixture({ sponsored: true });
    await expect(
      f.gate.complete(f.executionId, f.apiSignature),
    ).resolves.toMatchObject({ state: 'broadcast' });
    const execution = await f.execution();
    expect(execution.state).toBe('broadcast');
    expect(execution.signedTransaction).toBeNull();
    expect(execution.chainSignature).toBe(`sponsored-${f.executionId}`);
    f.rpc.status.mockResolvedValue({
      confirmationStatus: 'confirmed',
      err: null,
    });
    await expect(f.gate.reconcile(f.executionId)).resolves.toMatchObject({
      state: 'confirmed',
    });
  });

  it('fails signed bytes that never landed once their blockhash expired', async () => {
    const f = await fixture();
    f.rpc.broadcast.mockRejectedValue(new Error('RPC timeout'));
    await f.gate.complete(f.executionId, f.apiSignature);
    expect((await f.execution()).state).toBe('pending');
    f.rpc.blockhashValid.mockResolvedValue(false);
    await expect(f.gate.reconcile(f.executionId)).resolves.toMatchObject({
      state: 'failed',
    });
    expect((await f.execution()).errorCode).toBe('expired_unlanded');
    expect((await f.reservation()).status).toBe('released');
  });
});
