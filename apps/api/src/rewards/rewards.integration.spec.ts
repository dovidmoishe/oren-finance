import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { fakeSession } from '../auth/auth-session.testing';
import type { Database } from '../database/database.provider';
import * as schema from '../database/schema';
import {
  ExpiredPayoutUnconfirmedError,
  TreasuryShortfallError,
} from './payout.errors';
import { weekEnd, weekOf } from './ranking';
import { ClaimPeriodEndedError } from './rewards.errors';
import { RewardsRepository } from './rewards.repository';
import { RewardsService } from './rewards.service';
import type { SignedPayout } from './worker/payout-award';
import { PayoutProcessor } from './worker/payout-processor';
import { RewardsWorkerRepository } from './worker/rewards-worker.repository';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const url = process.env.MCP_TEST_POSTGRES_URL;
const describeDatabase = url ? describe : describe.skip;

describeDatabase('weekly stock rewards in Postgres', () => {
  let client: ReturnType<typeof postgres>;
  let db: Database;
  let worker: RewardsWorkerRepository;
  let api: RewardsService;
  const week = weekOf(new Date('2020-02-24T01:00:00Z'));
  const end = weekEnd(week);
  const mint = randomUUID();
  const wallet = randomUUID();
  const owner = randomUUID();
  const ownerSession = fakeSession({ userId: owner, wallets: [wallet] });

  beforeAll(async () => {
    if (
      !url ||
      !/^postgres(?:ql)?:\/\/(?:[^@/]+@)?(?:localhost|127\.0\.0\.1):\d+\/oren_mcp_test(?:\?|$)/.test(
        url,
      )
    )
      throw new Error('Requires the local oren_mcp_test database');
    client = postgres(url, { max: 6 });
    db = drizzle(client, { schema });
    await migrate(db, {
      migrationsFolder: resolve(process.cwd(), 'lib/db/migrations'),
    });
    worker = new RewardsWorkerRepository(db);
    api = new RewardsService(
      { WEEKLY_REWARDS_ENABLED: true },
      new RewardsRepository(db),
    );
  }, 90_000);

  afterAll(async () => {
    if (db) {
      await db.execute(
        sql`delete from reward_awards where week=${week.toISOString()}`,
      );
      await db.execute(
        sql`delete from reward_reviews where week=${week.toISOString()}`,
      );
      await db.execute(
        sql`delete from reward_weeks where starts_at=${week.toISOString()}`,
      );
      await db.execute(sql`delete from trade_fills where token_mint=${mint}`);
      await db.execute(
        sql`delete from executions where wallet_address like ${wallet + '%'}`,
      );
      await db.execute(sql`delete from reward_clearances where mint=${mint}`);
    }
    await client?.end({ timeout: 5 });
  });

  async function fill(
    user: string | null,
    order: string,
    total: number,
    date = week,
    side = 'sell',
  ) {
    const accountWallet = user && user !== owner ? wallet + user : wallet;
    const [execution] = await client<{ id: string }[]>`
      insert into executions(wallet_address,type,reward_user_id)
      values(${accountWallet},'stock_sale',${user}) returning id`;
    await client`insert into trade_fills(execution_id,order_key,transaction_signature,wallet_address,asset_id,ticker,token_mint,side,stock_amount,usd_notional,execution_price_usd,feature_source,provider,slot,block_time)
      values(${execution.id},${order},${randomUUID()},${accountWallet},'stock','TEST',${mint},${side},1,${total},${total},'direct','test',123,${date.toISOString()})`;
  }

  const award = async (id: string) =>
    (
      await client<
        {
          status: string;
          signature: string | null;
          signed_tx: string | null;
          paid_at: Date | null;
          alerted_issue: string | null;
          issue: string | null;
          fee: number;
          attempts: string[];
        }[]
      >`select status,signature,signed_tx,paid_at,alerted_issue,issue,network_fee_lamports::int fee,attempts from reward_awards where id=${id}`
    )[0];
  const ready = (id: string) =>
    client`update reward_awards set last_checked=null where id=${id}`;

  it('ranks distinct orders, fixes the top ten once, and pays a concurrent claim once', async () => {
    await client`insert into reward_weeks(starts_at,mints) values(${week.toISOString()},${client.array([mint])})`;
    // Each account has two orders: the first has two sell fills, the second is a buy.
    for (let i = 0; i < 11; i++) {
      const user = i === 0 ? owner : randomUUID();
      await fill(user, 'order1', 25);
      await fill(user, 'order1', 15);
      await fill(user, 'order2', 30 - i, week, 'buy');
      if (i > 0)
        await client`insert into reward_reviews values(${week.toISOString()},${user},${mint},true,'fixture')`;
    }
    await fill(null, 'unknown', 900);
    await fill(owner, 'outside', 999, end);

    const [winner] = await worker.ranking(week, [mint], owner);
    expect(winner).toMatchObject({ owner, volume: '70.00000000', trades: 2 });
    const after = end.getTime() + 16 * 60_000;
    expect(await worker.settle(week, after)).toBe(
      'Waiting for eligibility review',
    );
    await client`insert into reward_clearances values(${owner},${mint},'NG',now()+interval '1 day','fixture')`;
    await Promise.all([worker.settle(week, after), worker.settle(week, after)]);

    const awards = await client<{ id: string; user_id: string }[]>`
      select id,user_id from reward_awards where week=${week.toISOString()} order by place`;
    expect(awards).toHaveLength(10);
    expect(awards[0].user_id).toBe(owner);
    await expect(
      client`update reward_awards set wallet=(select wallet from reward_awards where id=${awards[0].id}) where id=${awards[1].id}`,
    ).rejects.toMatchObject({ code: '23505' });
    const [snapshot] = await client<{ kind: string; count: number }[]>`
      select jsonb_typeof(report) kind,jsonb_array_length(report) count from reward_weeks where starts_at=${week.toISOString()}`;
    expect(snapshot).toEqual({ kind: 'array', count: 12 });

    const id = awards[0].id;
    // Another account cannot see or claim it.
    await expect(
      api.claim(fakeSession({ userId: 'another', wallets: [wallet] }), id),
    ).rejects.toThrow('Award not found');
    // Nor can the owner once the award wallet is no longer linked.
    await expect(
      api.claim(fakeSession({ userId: owner, wallets: [] }), id),
    ).rejects.toThrow('no longer linked');
    expect(
      await Promise.all([
        api.claim(ownerSession, id),
        api.claim(ownerSession, id),
      ]),
    ).toEqual([
      { id, status: 'pending' },
      { id, status: 'pending' },
    ]);
    const summary = await api.summary(owner);
    expect('awards' in summary && summary.awards[0].status).toBe('pending');

    const signed: SignedPayout = {
      bytes: 'signed',
      signature: randomUUID(),
      amount: '7500',
      decimals: 3,
      slot: 1,
      height: 100,
    };
    const treasury = {
      prepare: jest
        .fn()
        .mockRejectedValueOnce(
          new TreasuryShortfallError('Top up test stock', mint),
        )
        .mockResolvedValue(signed),
      reconcile: jest
        .fn()
        .mockRejectedValueOnce(
          new ExpiredPayoutUnconfirmedError(signed.signature),
        )
        .mockResolvedValue({ state: 'paid', fee: 5000, rent: 0 }),
    };
    const alert = jest.fn().mockResolvedValue(undefined);
    const payouts = new PayoutProcessor(worker, treasury, alert);

    // A shortfall is held and alerted once.
    await payouts.processNext();
    expect(alert).toHaveBeenCalledTimes(1);
    expect((await award(id)).issue).toMatch(/^TreasuryShortfallError: /);
    await ready(id);
    // Two concurrent passes sign it once: the row lock skips the second.
    await Promise.all([payouts.processNext(), payouts.processNext()]);
    expect(treasury.prepare).toHaveBeenCalledTimes(2);
    expect((await award(id)).status).toBe('signed');
    // Expired without a receipt: held on its original signature, not re-signed.
    await ready(id);
    await payouts.processNext();
    expect(await award(id)).toMatchObject({
      status: 'unconfirmed',
      signature: signed.signature,
      signed_tx: signed.bytes,
      paid_at: null,
      alerted_issue: `expired:${signed.signature}`,
    });
    expect(alert).toHaveBeenLastCalledWith(
      expect.stringContaining(signed.signature),
    );
    // The worker keeps checking, and a late receipt still pays it.
    await ready(id);
    await payouts.processNext();
    expect(treasury.prepare).toHaveBeenCalledTimes(2);
    const paid = await api.summary(owner);
    expect('awards' in paid && paid.awards[0]).toMatchObject({
      status: 'paid',
      amount: '7.5',
      signature: signed.signature,
    });
    expect(await api.claim(ownerSession, id)).toEqual({ id, status: 'paid' });

    // A finalized failure is held, alerted once and never re-signed on its own.
    const failedAward = awards[2];
    const failedSignature = randomUUID();
    await client`update reward_awards set status='signed',claimed_at=now(),signature=${failedSignature},signed_tx='signed',raw_amount=1,expiry_height=1,prepared_slot=1 where id=${failedAward.id}`;
    treasury.reconcile
      .mockReset()
      .mockResolvedValue({ state: 'failed', fee: 5000 });
    for (let tick = 0; tick < 4; tick++) {
      await ready(failedAward.id);
      await payouts.processNext();
    }
    expect(treasury.reconcile).toHaveBeenCalledTimes(1);
    expect(treasury.prepare).toHaveBeenCalledTimes(2);
    expect(await award(failedAward.id)).toMatchObject({
      status: 'failed',
      signature: failedSignature,
      fee: 5000,
      alerted_issue: 'chain-failure',
    });
    // retry-failed needs the exact reviewed signature, then signs afresh.
    expect(await worker.retryAttempt(failedAward.id, 'other', 'failed')).toBe(
      false,
    );
    expect(
      await worker.retryAttempt(failedAward.id, failedSignature, 'failed'),
    ).toBe(true);
    expect(await award(failedAward.id)).toMatchObject({
      status: 'claimed',
      signature: null,
      attempts: [failedSignature],
    });

    // An unclaimed award past its deadline cannot be claimed.
    const late = awards[1];
    await client`update reward_awards set deadline=now()-interval '1 second' where id=${late.id}`;
    const lateWallet = (
      await client<
        { wallet: string }[]
      >`select wallet from reward_awards where id=${late.id}`
    )[0].wallet;
    await expect(
      api.claim(
        fakeSession({ userId: late.user_id, wallets: [lateWallet] }),
        late.id,
      ),
    ).rejects.toBeInstanceOf(ClaimPeriodEndedError);
  });

  it('returns an unconfirmed attempt to claimed only from that state and signature', async () => {
    const [row] = await client<{ id: string }[]>`
      select id from reward_awards where week=${week.toISOString()} and status='unclaimed' order by place limit 1`;
    const signature = randomUUID();
    await client`update reward_awards set status='unconfirmed',claimed_at=now(),deadline=now()+interval '1 day',signature=${signature},signed_tx='bytes' where id=${row.id}`;
    const results = await Promise.all([
      worker.retryAttempt(row.id, signature, 'unconfirmed'),
      worker.retryAttempt(row.id, signature, 'unconfirmed'),
    ]);
    expect(results.sort()).toEqual([false, true]);
    expect(await award(row.id)).toMatchObject({
      status: 'claimed',
      attempts: [signature],
    });
    await expect(
      client`update reward_awards set status='bogus' where id=${row.id}`,
    ).rejects.toMatchObject({ code: '23514' });
  });
});
