import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ranking, settle, WEEK, weekOf } from './ranking';
import { RewardsController } from './rewards.controller';
import { processPayout } from './payout';
import { Shortfall, UnconfirmedExpiredPayout } from './treasury';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));
const url = process.env.REWARDS_TEST_POSTGRES_URL;
(url ? describe : describe.skip)('weekly stock rewards in Postgres', () => {
  let db: postgres.Sql;
  const week = weekOf(new Date('2020-02-24T01:00:00Z')),
    end = new Date(+week + WEEK);
  const mint = randomUUID(),
    wallet = randomUUID(),
    owner = randomUUID();
  const getOwner = jest.fn();
  const checkWallet = jest.fn();
  let api: RewardsController;
  beforeAll(async () => {
    if (
      !/^postgresql:\/\/[^/]+@127\.0\.0\.1:\d+\/oren_rewards_test$/.test(
        url ?? '',
      )
    )
      throw new Error('Use an isolated local oren_rewards_test database');
    db = postgres(url!, { max: 6 });
    await migrate(drizzle(db), { migrationsFolder: 'lib/db/migrations' });
    api = new RewardsController(
      { client: db } as never,
      { requireAccountIdentity: getOwner, requireWallet: checkWallet } as never,
    );
  });
  afterAll(async () => {
    await db?.end();
  });
  it('counts distinct orders, fixes the top ten, and pays a concurrent claim once across restarts', async () => {
    const previous = process.env.WEEKLY_REWARDS_ENABLED;
    process.env.WEEKLY_REWARDS_ENABLED = 'true';
    try {
      // Each account has two orders. First order has two sell fills, second is a buy.
      await db`insert into reward_weeks(starts_at,mints) values(${week.toISOString()},${db.array([mint])})`;
      async function fill(
        user: string | null,
        order: string,
        total: number,
        date = week,
        side = 'sell',
      ) {
        const accountWallet = user && user !== owner ? wallet + user : wallet;
        const [execution] = await db<
          { id: string }[]
        >`insert into executions(wallet_address,type,reward_user_id)
          values(${accountWallet},'stock_sale',${user}) returning id`;
        await db`insert into trade_fills(execution_id,order_key,transaction_signature,wallet_address,asset_id,ticker,token_mint,side,stock_amount,usd_notional,execution_price_usd,feature_source,provider,slot,block_time)
          values(${execution.id},${order},${randomUUID()},${accountWallet},'stock','TEST',${mint},${side},1,${total},1,'direct','test',123,${date.toISOString()})`;
      }
      for (let i = 0; i < 11; i++) {
        const user = i === 0 ? owner : randomUUID();
        await fill(user, 'order1', 25);
        await fill(user, 'order1', 15);
        await fill(user, 'order2', 30 - i, week, 'buy');
        if (i > 0)
          await db`insert into reward_reviews values(${week.toISOString()},${user},${mint},true,'fixture')`;
      }
      await fill(null, 'unknown', 900);
      await fill(owner, 'outside', 999, end);
      const [winner] = await ranking(db, week, [mint], owner);
      expect(winner).toMatchObject({ owner, volume: '70.00000000', trades: 2 });
      expect(await settle(db, week)).toBe('Waiting for eligibility review');
      await db`insert into reward_clearances values(${owner},${mint},'NG',now()+interval '1 day','fixture')`;
      await Promise.all([settle(db, week), settle(db, week)]);
      const awards = await db<
        { id: string; user_id: string }[]
      >`select id,user_id from reward_awards where week=${week.toISOString()} order by place`;
      await expect(
        db`update reward_awards set wallet=(select wallet from reward_awards where id=${awards[0].id}) where id=${awards[1].id}`,
      ).rejects.toMatchObject({ code: '23505' });
      const [snapshot] = await db<
        { kind: string; count: number }[]
      >`select jsonb_typeof(report) kind,jsonb_array_length(report) count from reward_weeks where starts_at=${week.toISOString()}`;
      expect(snapshot).toEqual({ kind: 'array', count: 12 });
      expect(awards).toHaveLength(10);
      expect(awards[0].user_id).toBe(owner);
      const id = awards[0].id;
      getOwner.mockResolvedValue({ userId: 'another' });
      await expect(api.claim(id, 'auth')).rejects.toThrow();
      getOwner.mockResolvedValue({ userId: owner });
      checkWallet.mockResolvedValue(owner);
      await Promise.all([api.claim(id, 'auth'), api.claim(id, 'auth')]);
      expect((await api.mine('auth')).awards?.[0].status).toBe('pending');
      const signed = {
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
          .mockRejectedValueOnce(new Shortfall('Top up test stock', mint))
          .mockResolvedValue(signed),
        reconcile: jest
          .fn()
          .mockRejectedValueOnce(
            new UnconfirmedExpiredPayout(
              'Expired payout awaiting final receipt: ' + signed.signature,
            ),
          )
          .mockResolvedValue({ state: 'paid', fee: 5000, rent: 0 }),
      };
      const alert = jest.fn();
      const ready = () =>
        db`update reward_awards set last_checked=null where id=${id}`;
      await processPayout(db, treasury, alert);
      expect(alert).toHaveBeenCalledTimes(1);
      await ready();
      await Promise.all([
        processPayout(db, treasury, alert),
        processPayout(db, treasury, alert),
      ]);
      await ready();
      await processPayout(db, treasury, alert);
      const [unresolved] =
        await db`select signature,signed_tx,paid_at,failed_on_chain from reward_awards where id=${id}`;
      expect(unresolved).toEqual({
        signature: signed.signature,
        signed_tx: signed.bytes,
        paid_at: null,
        failed_on_chain: false,
      });
      expect(alert).toHaveBeenCalledWith(
        expect.stringContaining(signed.signature),
      );
      await ready();
      await processPayout(db, treasury, alert);
      expect(treasury.prepare).toHaveBeenCalledTimes(2);
      expect((await api.mine('auth')).awards?.[0]).toMatchObject({
        status: 'paid',
        amount: '7.5',
        signature: signed.signature,
      });
      expect((await api.claim(id, 'auth')).status).toBe('paid');
      const failedAward = awards[2];
      const failedSignature = randomUUID();
      await db`update reward_awards set claimed_at=now(),signature=${failedSignature},signed_tx='signed' where id=${failedAward.id}`;
      treasury.reconcile.mockResolvedValue({
        state: 'failed',
        fee: 5000,
        rent: 0,
      });
      treasury.reconcile.mockClear();
      for (let tick = 0; tick < 4; tick++) {
        await db`update reward_awards set last_checked=null where id=${failedAward.id}`;
        await processPayout(db, treasury, alert);
      }
      expect(treasury.reconcile).toHaveBeenCalledTimes(1);
      expect(treasury.prepare).toHaveBeenCalledTimes(2);
      const [held] =
        await db`select signature,failed_on_chain,network_fee_lamports::int fee,alerted_issue from reward_awards where id=${failedAward.id}`;
      expect(held).toEqual({
        signature: failedSignature,
        failed_on_chain: true,
        fee: 5000,
        alerted_issue: 'chain-failure',
      });
      const other = awards[1];
      await db`update reward_awards set deadline=now()-interval '1 second' where id=${other.id}`;
      getOwner.mockResolvedValue({ userId: other.user_id });
      checkWallet.mockResolvedValue(other.user_id);
      await expect(api.claim(other.id, 'auth')).rejects.toThrow(
        'Claim period has ended',
      );
    } finally {
      if (previous === undefined) delete process.env.WEEKLY_REWARDS_ENABLED;
      else process.env.WEEKLY_REWARDS_ENABLED = previous;
      await db`delete from reward_awards where week=${week.toISOString()}`;
      await db`delete from reward_reviews where week=${week.toISOString()}`;
      await db`delete from reward_weeks where starts_at=${week.toISOString()}`;
      await db`delete from trade_fills where token_mint=${mint}`;
      await db`delete from executions where wallet_address like ${wallet + '%'}`;
      await db`delete from reward_clearances where mint=${mint}`;
    }
  });
});
