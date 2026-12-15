import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { VolumeRepository } from '../analytics/volume.repository';
import { SenviokEmailService } from '../senviok/senviok.service';
import { NotificationDelivery, unsubscribeToken } from './delivery';
import { BriefRepository } from './brief.repository';
import { NotificationJobs, type Job } from './jobs';
import { NotificationConfig, type NotificationEnv } from './settings';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const pgUrl = process.env.MCP_TEST_POSTGRES_URL;
const run = pgUrl ? describe : describe.skip;
const secret = 'r'.repeat(40);
const wallet = 'Wa11etReceipts1111111111111111111111111111';
const signature = '5igReceipts' + '1'.repeat(77);
const env = {
  NOTIFICATION_APP_ORIGIN: 'https://oren.example',
  NOTIFICATION_API_ORIGIN: 'https://api.oren.example',
  NOTIFICATION_UNSUBSCRIBE_SECRET: secret,
  NOTIFICATION_EMAIL_PER_MINUTE: '10',
  TRADE_RECEIPTS_ENABLED: 'true',
};

run('trade receipts on a fully migrated database', () => {
  const name = `oren_receipts_${randomUUID().replaceAll('-', '')}`;
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  let jobs: NotificationJobs;
  let volume: VolumeRepository;
  const notificationEnv: NotificationEnv = { ...env };
  const config = new NotificationConfig(notificationEnv);

  beforeAll(async () => {
    const url = new URL(pgUrl!);
    if (url.hostname !== '127.0.0.1')
      throw new Error('Use a disposable local Postgres');
    admin = postgres(pgUrl!, { max: 1 });
    await admin.unsafe(`create database ${name}`);
    url.pathname = `/${name}`;
    client = postgres(url.href, { max: 2, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: 'lib/db/migrations' });
    jobs = new NotificationJobs(drizzle(client) as never, config);
    volume = new VolumeRepository(drizzle(client) as never, config, {
      SOLANA_NETWORK: 'mainnet',
    });
  }, 60_000);

  afterAll(async () => {
    if (client) await client.end();
    if (admin) {
      await admin.unsafe(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
  });

  beforeEach(async () => {
    await client`truncate notification_jobs, notification_budgets, user_preferences, trade_fills, execution_jobs, executions cascade`;
  });

  async function confirmFill() {
    const [execution] =
      await client`insert into executions (wallet_address, type, ticker, status)
      values (${wallet}, 'stock_purchase', 'NVDA', 'submitted') returning id`;
    const executionId = String(execution.id);
    const [job] =
      await client`insert into execution_jobs (kind, dedupe_key, execution_id, transaction_signature, status)
      values ('swap_fill', ${`fill:${signature}`}, ${executionId}, ${signature}, 'processing') returning id`;
    const fill = {
      executionId,
      transactionSignature: signature,
      fillIndex: 0,
      walletAddress: wallet,
      assetId: 'nvda',
      ticker: 'NVDA',
      tokenMint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
      side: 'buy' as const,
      stockAmount: 0.27184512,
      usdNotional: 49.85,
      executionPriceUsd: 183.38,
      featureSource: 'direct' as const,
      provider: 'jupiter',
      slot: 1,
      blockTime: new Date('2026-12-07T14:32:10Z'),
    };
    await volume.completeFill(String(job.id), fill);
    await volume.completeFill(String(job.id), fill);
  }

  async function optIn(userId: string, wallets: string[], on = true) {
    await client`insert into user_preferences (user_id, sectors, morning_brief, breaking_news, brief_time, time_zone, trade_receipts, receipt_wallets)
      values (${userId}, '{}', false, false, '08:00', 'America/New_York', ${on}, ${wallets})`;
  }

  function delivery(identity: { email?: string; wallet?: string }) {
    const provider = new SenviokEmailService({});
    const sendEmail = jest
      .spyOn(provider, 'sendEmail')
      .mockResolvedValue({ id: 'msg_receipt' });
    const auth = {
      getNotificationIdentity: jest.fn().mockResolvedValue(identity),
    };
    return {
      sendEmail,
      auth,
      delivery: new NotificationDelivery(
        jobs,
        auth as unknown as PrivyWalletAuth,
        provider,
        config,
      ),
    };
  }

  async function claimReceipt(): Promise<Job> {
    const [pending] = await jobs.pending('receipt-email');
    const job = await jobs.claim(pending.id, 'receipt-email');
    if (!job) throw new Error('receipt job was not claimable');
    return job;
  }

  it('counts only confirmed stock trades matching both the brief wallet and signature', async () => {
    const brief = new BriefRepository(drizzle(client) as never);
    const sig = randomUUID();
    const pending = randomUUID();
    const cancellation = randomUUID();
    await client`insert into executions (wallet_address, type, status, transaction_signature)
      values (${wallet}, 'stock_purchase', 'submitted', ${pending}),
             (${wallet}, 'limit_cancel', 'confirmed', ${cancellation}),
             (${wallet}, 'stock_purchase', 'confirmed', ${sig})`;
    expect(await brief.hasConfirmedTrade(wallet, pending)).toBe(false);
    expect(await brief.hasConfirmedTrade(wallet, cancellation)).toBe(false);
    expect(await brief.hasConfirmedTrade(wallet, sig)).toBe(true);
    expect(await brief.hasConfirmedTrade('another-wallet', sig)).toBe(false);
    expect(await brief.hasConfirmedTrade(wallet, randomUUID())).toBe(false);
  });

  it('queues one receipt per confirmed fill, only for the opted-in owner', async () => {
    await optIn('owner', [wallet]);
    await optIn('opted-out', [wallet], false);
    await optIn('other', ['SomeoneE1se111111111111111111111111111111']);
    await confirmFill();
    const queued =
      await client`select user_id, kind, payload from notification_jobs`;
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      user_id: 'owner',
      kind: 'receipt-email',
      payload: {
        wallet,
        ticker: 'NVDA',
        side: 'buy',
        transactionSignature: signature,
        timeZone: 'America/New_York',
        network: 'mainnet',
      },
    });
  });

  it('queues nothing while receipts are switched off for the deployment', async () => {
    notificationEnv.TRADE_RECEIPTS_ENABLED = 'false';
    try {
      await optIn('owner', [wallet]);
      await confirmFill();
      expect(await client`select id from notification_jobs`).toHaveLength(0);
    } finally {
      notificationEnv.TRADE_RECEIPTS_ENABLED = 'true';
    }
  });

  it('sends the branded receipt to the wallet owner, then stops on unsubscribe', async () => {
    await optIn('owner', [wallet]);
    await confirmFill();
    const job = await claimReceipt();
    const { delivery: send, sendEmail } = delivery({
      email: 'owner@example.test',
      wallet,
    });
    await send.send(job);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const message = sendEmail.mock.calls[0][0];
    expect(message.to).toBe('owner@example.test');
    expect(message.subject).toBe('You bought NVDA · $49.85');
    expect(message.html).toContain('https://oren.example/email/valley.jpg');
    expect(message.html).toContain('0.2718 NVDA');
    expect(message.html).toContain(`https://solscan.io/tx/${signature}`);
    expect(message.text).toContain(
      'Turn off trade receipts: https://api.oren.example/api/notifications/unsubscribe/',
    );
    const [row] =
      await client`select state, provider_id from notification_jobs where id = ${job.id}`;
    expect(row).toMatchObject({
      state: 'accepted',
      provider_id: 'msg_receipt',
    });

    expect(
      await send.subscription(unsubscribeToken(job.id, secret), true),
    ).toBe('receipt-email');
    const [prefs] =
      await client`select trade_receipts from user_preferences where user_id = 'owner'`;
    expect(prefs.trade_receipts).toBe(false);
  });

  it('cancels when the wallet no longer belongs to the account', async () => {
    await optIn('owner', [wallet]);
    await confirmFill();
    const job = await claimReceipt();
    const { delivery: send, sendEmail } = delivery({
      email: 'owner@example.test',
      wallet: undefined,
    });
    await send.send(job);
    expect(sendEmail).not.toHaveBeenCalled();
    const [row] =
      await client`select state from notification_jobs where id = ${job.id}`;
    expect(row.state).toBe('canceled');
  });

  it('does not send after the person turns receipts off', async () => {
    await optIn('owner', [wallet]);
    await confirmFill();
    const job = await claimReceipt();
    await client`update user_preferences set trade_receipts = false where user_id = 'owner'`;
    const { delivery: send, sendEmail } = delivery({
      email: 'owner@example.test',
      wallet,
    });
    await send.send(job);
    expect(sendEmail).not.toHaveBeenCalled();
    const [row] =
      await client`select state from notification_jobs where id = ${job.id}`;
    expect(row.state).toBe('canceled');
  });
});
