import { Logger } from '@nestjs/common';
import {
  describePayoutFailure,
  ExpiredPayoutUnconfirmedError,
} from '../payout.errors';
import {
  CHAIN_FAILURE_ALERT,
  type LockedPayout,
  type RewardsWorkerRepository,
} from './rewards-worker.repository';
import type { Treasury } from './treasury';

export type OperatorAlert = (message: string) => Promise<void>;

/**
 * One payout step per pass: sign a claimed award, or reconcile a signed one.
 * Failures are recorded on the award and alerted once per distinct cause;
 * they never stop other awards from being worked.
 */
export class PayoutProcessor {
  private readonly logger = new Logger(PayoutProcessor.name);

  constructor(
    private readonly repository: Pick<
      RewardsWorkerRepository,
      'withNextPayout' | 'referencePrice'
    >,
    private readonly treasury: Pick<Treasury, 'prepare' | 'reconcile'>,
    private readonly alert: OperatorAlert,
  ) {}

  /** Returns whether an award was due. */
  processNext(): Promise<boolean> {
    return this.repository.withNextPayout((payout) => this.step(payout));
  }

  private async step(payout: LockedPayout): Promise<void> {
    const { award } = payout;
    if (award.status === 'failed') return this.reportChainFailure(payout);
    try {
      if (award.status === 'claimed') {
        const price = await this.repository.referencePrice(award.mint);
        await payout.recordSigned(await this.treasury.prepare(award, price));
        return;
      }
      const outcome = await this.treasury.reconcile(award);
      if (outcome === 'pending') return;
      if (outcome.state === 'paid')
        await payout.markPaid(outcome.fee, outcome.rent);
      else await payout.markFailed(outcome.fee);
    } catch (error) {
      if (error instanceof ExpiredPayoutUnconfirmedError)
        await payout.markUnconfirmed();
      await this.recordFailure(payout, error);
    }
  }

  private async recordFailure(payout: LockedPayout, error: unknown) {
    const { award } = payout;
    const { issue, alertKey } = describePayoutFailure(error);
    await payout.recordIssue(issue);
    this.logger.warn(
      `Reward payout held: awardId=${award.id} error=${error instanceof Error ? error.name : 'unknown'}`,
    );
    if (award.alertedIssue === alertKey) return;
    try {
      await this.alert(`Weekly reward ${award.id}: ${issue}`);
    } catch (alertError) {
      // Keep the attempt and let other claims run while email is unavailable.
      this.logger.warn(
        `Reward operator alert not delivered: awardId=${award.id} error=${alertError instanceof Error ? alertError.name : 'unknown'}`,
      );
      return;
    }
    await payout.markAlerted(alertKey);
  }

  /** A finalized failure holds the award until an operator runs retry-failed. */
  private async reportChainFailure(payout: LockedPayout) {
    const { award } = payout;
    try {
      await this.alert(
        `Weekly reward ${award.id} failed on chain. Review transaction ${award.signature} before retrying.`,
      );
    } catch (error) {
      this.logger.warn(
        `Failed payout alert not delivered: awardId=${award.id} error=${error instanceof Error ? error.name : 'unknown'}`,
      );
      return;
    }
    await payout.markAlerted(CHAIN_FAILURE_ALERT);
  }
}
