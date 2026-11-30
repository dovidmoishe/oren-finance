import 'dotenv/config';
import postgres from 'postgres';
import { PublicKey } from '@solana/web3.js';
import {
  type Campaign,
  ranking,
  settle,
  thresholds,
  WEEK,
  weekOf,
} from './ranking';
import { RewardsConfigurationError, Treasury, setting } from './treasury';
import { processPayout } from './payout';
import {
  backgroundWorkersEnabled,
  assertFinancialExecutionEnabled,
} from '../config/deployment';
import { SenviokEmailService } from '../senviok/senviok.service';

function monday(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new RewardsConfigurationError('Supply UTC Monday as YYYY-MM-DD');
  const d = new Date(value + 'T00:00:00Z');
  if (+weekOf(d) !== +d || d.toISOString().slice(0, 10) !== value)
    throw new RewardsConfigurationError('Invalid UTC Monday');
  return d;
}
function mints() {
  return [
    ...new Set(
      setting('REWARDS_STOCK_MINTS')
        .split(',')
        .map((v) => new PublicKey(v.trim()).toBase58()),
    ),
  ];
}
async function main() {
  const [command, date, user, decision, ...reason] = process.argv.slice(2);
  const db = postgres(setting('REWARDS_DATABASE_URL'), { max: 3 });
  try {
    if (command === 'report') {
      const week = monday(date);
      const [w] = await db<
        Campaign[]
      >`select * from reward_weeks where starts_at=${week.toISOString()}`;
      const rows = w?.report ?? (await ranking(db, week, w?.mints ?? mints()));
      const qualified = rows.filter(thresholds);
      const shortlist = qualified
        .filter((r) => r.eligible !== false)
        .slice(0, 10);
      const payouts =
        await db`select id,place,ticker,claimed_at,paid_at,signature,network_fee_lamports,rent_lamports,issue from reward_awards where week=${week.toISOString()} order by place`;
      const following = await ranking(
        db,
        new Date(+week + WEEK),
        w?.mints ?? mints(),
      );
      const returning = new Set(following.map((r) => r.owner));
      const paid = await db<
        { user_id: string }[]
      >`select user_id from reward_awards where week=${week.toISOString()} and paid_at is not null`;
      const retained = paid.filter((a) => returning.has(a.user_id)).length;
      console.log(
        JSON.stringify(
          {
            week,
            accounts: rows,
            settledAt: w?.settled_at ?? null,
            metTradeThresholds: qualified.length,
            unattributedFills:
              rows.find((r) => r.owner === null)?.fills.length ?? 0,
            provisionalWinners: shortlist.map((r, index) => ({
              place: index + 1,
              account: r.owner,
              ticker: r.ticker,
              volume: r.volume,
              trades: r.trades,
              eligibilityVerified: r.eligible === true,
            })),
            payouts,
            returningRecipients: retained,
            rewardDollarsPerReturningTrader: retained
              ? (paid.length * 5) / retained
              : null,
          },
          null,
          2,
        ),
      );
      return;
    }
    assertFinancialExecutionEnabled();
    if (command === 'retry-failed') {
      if (!date || !user)
        throw new RewardsConfigurationError(
          'Supply award ID and reviewed failed signature',
        );
      const result =
        await db`update reward_awards set attempts=attempts||jsonb_build_array(signature),signature=null,signed_tx=null,failed_on_chain=false,issue=null,alerted_issue=null,last_checked=null
        where id=${date} and signature=${user} and failed_on_chain and paid_at is null returning id`;
      if (!result.length)
        throw new RewardsConfigurationError(
          'No matching finalized failed attempt',
        );
      return;
    }
    if (command === 'clear') {
      const [account, mint, until, country, ...details] = process.argv.slice(3);
      const expiry = new Date(until);
      if (
        !account ||
        !/^[A-Z]{2}$/.test(country) ||
        !details.join(' ').trim() ||
        !(expiry.getTime() > Date.now())
      )
        throw new RewardsConfigurationError(
          'Invalid account eligibility evidence',
        );
      new PublicKey(mint);
      await db`insert into reward_clearances(user_id,mint,country,valid_until,evidence)
        values(${account},${mint},${country},${expiry.toISOString()},${details.join(' ')})
        on conflict(user_id,mint) do update set country=excluded.country,valid_until=excluded.valid_until,evidence=excluded.evidence`;
      return;
    }
    if (command === 'pause' || command === 'resume') {
      const result =
        await db`update reward_weeks set paused=${command === 'pause'} where starts_at=${monday(date).toISOString()} returning starts_at`;
      if (!result.length) throw new RewardsConfigurationError('Week not found');
      return;
    }
    if (command === 'review') {
      if (
        !user ||
        !['allow', 'exclude'].includes(decision) ||
        !reason.join(' ').trim()
      )
        throw new RewardsConfigurationError(
          'Supply account, allow/exclude and review reason',
        );
      const week = monday(date);
      await db.begin(async (tx) => {
        const [w] = await tx<
          Pick<Campaign, 'mints' | 'settled_at'>[]
        >`select settled_at,mints from reward_weeks where starts_at=${week.toISOString()} for update`;
        if (!w || w.settled_at)
          throw new RewardsConfigurationError('Week is missing or settled');
        if (+week + WEEK > Date.now())
          throw new RewardsConfigurationError('Review after the week closes');
        const [candidate] = await ranking(tx, week, w.mints, user);
        if (!candidate || !thresholds(candidate))
          throw new RewardsConfigurationError('No qualifying trades');
        await tx`insert into reward_reviews(week,user_id,reviewed_mint,eligible,reason) values(${week.toISOString()},${user},${candidate.mint},${decision === 'allow'},${reason.join(' ')})
          on conflict(week,user_id) do update set reviewed_mint=excluded.reviewed_mint,eligible=excluded.eligible,reason=excluded.reason`;
      });
      return;
    }
    if (command !== 'worker')
      throw new RewardsConfigurationError(
        'Choose report, clear, review, pause, resume, retry-failed or worker',
      );
    if (
      process.env.WEEKLY_REWARDS_ENABLED !== 'true' ||
      !backgroundWorkersEnabled()
    )
      return;
    const start = monday(setting('REWARDS_FIRST_WEEK'));
    const tokens = mints();
    const email = new SenviokEmailService({
      SENVIOK_API_KEY: process.env.SENVIOK_API_KEY,
      SENVIOK_FROM: process.env.SENVIOK_FROM,
    });
    const alert = async (message: string) => {
      console.warn(message);
      await email.sendEmail({
        to: setting('REWARDS_ALERT_EMAIL'),
        subject: 'Oren weekly reward needs attention',
        text: message,
      });
    };
    const treasury =
      process.env.REWARDS_PAYOUTS_ENABLED === 'true' ? new Treasury() : null;
    let running = true;
    process.once('SIGINT', () => {
      running = false;
    });
    process.once('SIGTERM', () => {
      running = false;
    });
    let nextSettlementCheck = 0;
    while (running) {
      try {
        if (Date.now() >= nextSettlementCheck) {
          const current = weekOf().toISOString();
          await db`insert into reward_weeks(starts_at,mints)
            select monday,string_to_array(${tokens.join(',')}, ',') from generate_series(
              ${start.toISOString()}::timestamptz,${current}::timestamptz,interval '168 hours'
            ) monday on conflict do nothing`;
          const weeks = await db<
            { starts_at: Date }[]
          >`select starts_at from reward_weeks where settled_at is null and starts_at<${current} order by starts_at`;
          for (const w of weeks) await settle(db, new Date(w.starts_at));
          nextSettlementCheck = Date.now() + 60_000;
        }
        if (treasury) await processPayout(db, treasury, alert);
      } catch {
        console.error(
          'Rewards worker tick failed; check database, signer and alert configuration',
        );
      }
      if (running) await new Promise((r) => setTimeout(r, 5000));
    }
  } finally {
    await db.end();
  }
}
void main().catch((error) => {
  console.error(
    error instanceof RewardsConfigurationError
      ? error.message
      : 'Rewards operation failed',
  );
  process.exitCode = 1;
});
