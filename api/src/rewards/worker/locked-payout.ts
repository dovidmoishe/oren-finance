import { eq, sql } from 'drizzle-orm';
import { transition } from '../../common/state/transition';
import type { Database } from '../../database/database.provider';
import { rewardAwards } from '../../database/schema';
import { payoutStates, type RewardPayoutStatus } from '../payout-states';
import type { PayoutAward, SignedPayout } from './payout-award';

export type PayoutTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

/**
 * Writes on one locked award inside the payout transaction. Status moves go
 * through `transition`, so a move from the wrong state changes nothing.
 */
export class LockedPayout {
  constructor(
    private readonly tx: PayoutTransaction,
    readonly award: PayoutAward,
  ) {}

  private move(
    to: RewardPayoutStatus,
    set: Parameters<
      typeof transition<typeof rewardAwards, RewardPayoutStatus>
    >[1]['set'],
    from?: readonly RewardPayoutStatus[],
  ) {
    return transition(this.tx, {
      table: rewardAwards,
      machine: payoutStates,
      idColumn: rewardAwards.id,
      stateColumn: rewardAwards.status,
      stateKey: 'status',
      id: this.award.id,
      to,
      from,
      set,
    });
  }

  recordSigned(signed: SignedPayout) {
    return this.move('signed', {
      signedTx: signed.bytes,
      signature: signed.signature,
      rawAmount: signed.amount,
      decimals: signed.decimals,
      expiryHeight: signed.height,
      preparedSlot: signed.slot,
      issue: null,
      alertedIssue: null,
    });
  }

  markPaid(fee: number, rent: number) {
    return this.move('paid', {
      paidAt: new Date(),
      networkFeeLamports: sql`${rewardAwards.networkFeeLamports} + ${fee}`,
      rentLamports: rent,
      issue: null,
    });
  }

  markFailed(fee: number) {
    return this.move('failed', {
      issue: 'Finalized transaction failed',
      alertedIssue: null,
      networkFeeLamports: sql`${rewardAwards.networkFeeLamports} + ${fee}`,
    });
  }

  /** signed -> unconfirmed; an award already unconfirmed stays as it is. */
  markUnconfirmed() {
    return this.move('unconfirmed', {}, ['signed']);
  }

  async recordIssue(issue: string) {
    await this.tx
      .update(rewardAwards)
      .set({ issue })
      .where(eq(rewardAwards.id, this.award.id));
  }

  async markAlerted(alertKey: string) {
    await this.tx
      .update(rewardAwards)
      .set({ alertedIssue: alertKey })
      .where(eq(rewardAwards.id, this.award.id));
  }
}
