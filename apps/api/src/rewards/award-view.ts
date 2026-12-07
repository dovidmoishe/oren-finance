import { formatRaw } from '../common/amount';
import type { RewardPayoutStatus } from './payout-states';

/** What the Portfolio card shows for one award. */
export type AwardDisplayStatus =
  'available' | 'pending' | 'paused' | 'paid' | 'expired';

export interface AwardRow {
  id: string;
  ticker: string;
  deadline: Date;
  status: RewardPayoutStatus;
  weekPaused: boolean;
  signature: string | null;
  rawAmount: string | null;
  decimals: number | null;
}

export interface AwardView {
  id: string;
  ticker: string;
  deadline: string;
  status: AwardDisplayStatus;
  /** The payout transaction, once paid. */
  signature: string | null;
  /** Exact stock amount delivered, once paid. */
  amount: string | null;
}

export function displayStatus(
  row: Pick<AwardRow, 'status' | 'weekPaused' | 'deadline'>,
  now: Date,
): AwardDisplayStatus {
  if (row.status === 'paid') return 'paid';
  if (row.status !== 'unclaimed') return row.weekPaused ? 'paused' : 'pending';
  return row.deadline <= now ? 'expired' : 'available';
}

export function awardView(row: AwardRow, now: Date): AwardView {
  const paid = row.status === 'paid';
  return {
    id: row.id,
    ticker: row.ticker,
    deadline: row.deadline.toISOString(),
    status: displayStatus(row, now),
    signature: paid ? row.signature : null,
    amount:
      paid && row.rawAmount !== null && row.decimals !== null
        ? formatRaw(row.rawAmount, row.decimals)
        : null,
  };
}
