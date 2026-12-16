import { PublicKey } from '@solana/web3.js';
import { assertFinancialExecutionEnabled } from '../../config/deployment';
import {
  parseMints,
  parseMonday,
  type RewardsWorkerEnv,
} from '../../config/rewards-worker-env';
import { ExpiredPayoutNotProvenError } from '../payout.errors';
import { meetsThresholds, weekEnd } from '../ranking';
import {
  RewardsOperatorError,
  type RewardsWorkerRepository,
} from './rewards-worker.repository';
import type { Treasury } from './treasury';

/** The award's USD value, for the retention ratio in the report. */
const AWARD_USD = 5;

export interface CliContext {
  env: RewardsWorkerEnv;
  repository: RewardsWorkerRepository;
  /** Built on demand: only retry-expired needs the treasury. */
  treasury: () => Treasury;
  print: (value: unknown) => void;
}

type Command = (context: CliContext, args: string[]) => Promise<void>;

/** Operator commands, one entry each. `worker` is handled by main.ts. */
export const REWARDS_COMMANDS: Record<string, Command> = {
  report,
  clear,
  review,
  pause: (context, args) => setPaused(context, args, true),
  resume: (context, args) => setPaused(context, args, false),
  'retry-failed': retryFailed,
  'retry-expired': retryExpired,
};

/** Read-only. Contains private account and wallet identifiers. */
async function report(
  { env, repository, print }: CliContext,
  [date]: string[],
) {
  const week = parseMonday(date);
  const campaign = await repository.weekCampaign(week);
  const mints = campaign?.mints ?? parseMints(env.REWARDS_STOCK_MINTS);
  const accounts =
    // The frozen report was written by settle() from ranking rows.
    (campaign?.report as Awaited<
      ReturnType<RewardsWorkerRepository['ranking']>
    > | null) ?? (await repository.ranking(week, mints));
  const qualified = accounts.filter(meetsThresholds);
  const payouts = await repository.weekPayouts(week);
  const following = await repository.ranking(weekEnd(week), mints);
  const returning = new Set(following.map((row) => row.owner));
  const paid = payouts.filter((award) => award.status === 'paid');
  const retained = paid.filter((award) => returning.has(award.userId)).length;
  print({
    week,
    accounts,
    settledAt: campaign?.settledAt ?? null,
    metTradeThresholds: qualified.length,
    unattributedFills:
      accounts.find((row) => row.owner === null)?.fills.length ?? 0,
    provisionalWinners: qualified
      .filter((row) => row.eligible !== false)
      .slice(0, 10)
      .map((row, index) => ({
        place: index + 1,
        account: row.owner,
        ticker: row.ticker,
        volume: row.volume,
        trades: row.trades,
        eligibilityVerified: row.eligible === true,
      })),
    payouts: payouts.map(({ userId: _userId, ...award }) => award),
    returningRecipients: retained,
    rewardDollarsPerReturningTrader: retained
      ? (paid.length * AWARD_USD) / retained
      : null,
  });
}

async function clear(
  { repository }: CliContext,
  [account, mint, until, country, ...details]: string[],
) {
  const validUntil = new Date(until ?? '');
  const evidence = details.join(' ').trim();
  if (
    !account ||
    !/^[A-Z]{2}$/.test(country ?? '') ||
    !evidence ||
    !(validUntil.getTime() > Date.now())
  )
    throw new RewardsOperatorError('Invalid account eligibility evidence');
  try {
    new PublicKey(mint ?? '');
  } catch {
    throw new RewardsOperatorError('Invalid mint');
  }
  await repository.setClearance({
    userId: account,
    mint,
    country,
    validUntil,
    evidence,
  });
}

async function review(
  { repository }: CliContext,
  [date, account, decision, ...reason]: string[],
) {
  const why = reason.join(' ').trim();
  if (!account || !['allow', 'exclude'].includes(decision ?? '') || !why)
    throw new RewardsOperatorError(
      'Supply account, allow/exclude and review reason',
    );
  await repository.review({
    week: parseMonday(date),
    userId: account,
    eligible: decision === 'allow',
    reason: why,
  });
}

async function setPaused(
  { repository }: CliContext,
  [date]: string[],
  paused: boolean,
) {
  if (!(await repository.setPaused(parseMonday(date), paused)))
    throw new RewardsOperatorError('Week not found');
}

/** Authorizes a fresh attempt after a reviewed, finalized failure. */
async function retryFailed(
  { repository }: CliContext,
  [awardId, signature]: string[],
) {
  if (!awardId || !signature)
    throw new RewardsOperatorError(
      'Supply award ID and reviewed failed signature',
    );
  if (!(await repository.retryAttempt(awardId, signature, 'failed')))
    throw new RewardsOperatorError('No matching finalized failed attempt');
}

/**
 * Authorizes a fresh attempt for an expired, unconfirmed transfer, only after
 * the treasury proves on chain, at this moment, that the attempt can never
 * land and is absent from complete finalized history.
 */
async function retryExpired(
  { repository, treasury }: CliContext,
  [awardId, signature]: string[],
) {
  if (!awardId || !signature)
    throw new RewardsOperatorError(
      'Supply award ID and the expired signature you reviewed',
    );
  const award = await repository.findPayout(awardId);
  if (award?.status !== 'unconfirmed' || award.signature !== signature)
    throw new RewardsOperatorError('No matching unconfirmed expired attempt');
  await treasury().proveExpiredAbsent(award);
  if (!(await repository.retryAttempt(awardId, signature, 'unconfirmed')))
    throw new ExpiredPayoutNotProvenError(
      `${signature}: the award changed while it was being checked`,
    );
}

/** Commands other than `report` can change money state; previews refuse them. */
export async function runRewardsCommand(
  context: CliContext,
  command: string | undefined,
  args: string[],
): Promise<void> {
  const run = command ? REWARDS_COMMANDS[command] : undefined;
  if (!run)
    throw new RewardsOperatorError(
      `Choose ${[...Object.keys(REWARDS_COMMANDS), 'worker'].join(', ')}`,
    );
  if (command !== 'report') assertFinancialExecutionEnabled();
  await run(context, args);
}
