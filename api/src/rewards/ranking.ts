/** Weekly ranking rules. Pure: the SQL that gathers candidates lives in ranking.query.ts. */

export const WEEK_MS = 7 * 86_400_000;
/** Settlement waits this long after close for fill reconciliation. */
export const SETTLEMENT_GRACE_MS = 15 * 60_000;
export const WINNERS_PER_WEEK = 10;
/** Gross volume, whole USD, an account needs. */
export const MIN_VOLUME_USD = 50n;
export const MIN_ORDERS = 2;

/** The UTC Monday 00:00 that starts the week containing `time`. */
export function weekOf(time = new Date()): Date {
  const date = new Date(time);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date;
}

export function weekEnd(week: Date): Date {
  return new Date(week.getTime() + WEEK_MS);
}

/** One account's week, as ranked by the database. A null owner groups unattributed fills. */
export type Candidate = {
  owner: string | null;
  wallet: string;
  mint: string;
  ticker: string;
  /** Exact USD notional, numeric text. */
  volume: string;
  trades: number;
  fills: string[];
  /** true cleared, false excluded, null needs review. */
  eligible: boolean | null;
  review_reason: string | null;
  shared_wallet: boolean;
  buy_and_sell: boolean;
  rapid_reversal: boolean;
};

export function meetsThresholds(candidate: Candidate): boolean {
  // Trades are valued in USDC. Compare the whole-dollar part exactly at the $50 boundary.
  return (
    candidate.owner !== null &&
    BigInt(candidate.volume.split('.')[0]) >= MIN_VOLUME_USD &&
    candidate.trades >= MIN_ORDERS
  );
}

/** The top accounts still in the running: qualified and not excluded. In ranked order. */
export function shortlist(report: readonly Candidate[]): Candidate[] {
  return report
    .filter((c) => meetsThresholds(c) && c.eligible !== false)
    .slice(0, WINNERS_PER_WEEK);
}

export type SettlementDecision =
  | { settle: false; reason: string }
  | { settle: true; winners: (Candidate & { owner: string })[] };

/** Whether a closed week's ranking can be fixed now, and its winners in place order. */
export function settlementDecision(
  report: readonly Candidate[],
): SettlementDecision {
  const winners = shortlist(report);
  if (new Set(winners.map((c) => c.wallet)).size !== winners.length)
    return { settle: false, reason: 'Waiting for shared payout wallet review' };
  if (winners.some((c) => c.eligible === null))
    return { settle: false, reason: 'Waiting for eligibility review' };
  return {
    settle: true,
    // meetsThresholds() rejected every null owner.
    winners: winners as (Candidate & { owner: string })[],
  };
}

/** Whether the week has closed long enough ago for fills to have reconciled. */
export function settlementDue(week: Date, now = Date.now()): boolean {
  return now >= week.getTime() + WEEK_MS + SETTLEMENT_GRACE_MS;
}
