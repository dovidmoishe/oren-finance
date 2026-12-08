import { Inject, Injectable } from '@nestjs/common';
import type { AuthSession } from '../auth/auth-session';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { awardView, type AwardView } from './award-view';
import { weekEnd, weekOf } from './ranking';
import {
  AwardNotFoundError,
  AwardWalletNotLinkedError,
  ClaimPeriodEndedError,
  RewardsDisabledError,
} from './rewards.errors';
import { RewardsRepository } from './rewards.repository';

export type WeeklyRewardsSummary =
  | { enabled: false }
  | {
      enabled: boolean;
      current: {
        /** Exact USD volume so far, numeric text. */
        volume: string;
        trades: number;
        endsAt: string;
      } | null;
      awards: AwardView[];
    };

export interface ClaimResult {
  id: string;
  status: 'pending' | 'paid';
}

@Injectable()
export class RewardsService {
  constructor(
    @Inject(APP_ENV)
    private readonly env: Pick<AppEnv, 'WEEKLY_REWARDS_ENABLED'>,
    private readonly repository: RewardsRepository,
  ) {}

  async summary(
    userId: string,
    now = new Date(),
  ): Promise<WeeklyRewardsSummary> {
    if (!this.env.WEEKLY_REWARDS_ENABLED) return { enabled: false };
    const week = weekOf(now);
    const mints = await this.repository.weekMints(week);
    const progress = mints
      ? await this.repository.accountProgress(week, mints, userId)
      : null;
    const awards = (await this.repository.recentAwards(userId)).map((row) =>
      awardView(row, now),
    );
    return {
      enabled: Boolean(mints) || awards.length > 0,
      current: mints
        ? {
            volume: progress?.volume ?? '0',
            trades: progress?.trades ?? 0,
            endsAt: weekEnd(week).toISOString(),
          }
        : null,
      awards,
    };
  }

  /**
   * Claims an award for the signed-in account. Idempotent: a claimed award
   * reports its payout state. A first claim also requires that the award's
   * wallet is still linked to this account.
   */
  async claim(session: AuthSession, id: string): Promise<ClaimResult> {
    if (!this.env.WEEKLY_REWARDS_ENABLED) throw new RewardsDisabledError();
    const award = await this.repository.findOwnedAward(id, session.userId);
    if (!award) throw new AwardNotFoundError();
    if (award.status === 'unclaimed') {
      if (!session.ownsWallet(award.wallet))
        throw new AwardWalletNotLinkedError();
      if (await this.repository.claim(id, session.userId))
        return { id, status: 'pending' };
    }
    // Lost a race to another claim, or the deadline passed: re-read to tell which.
    const current = await this.repository.findOwnedAward(id, session.userId);
    if (!current || current.status === 'unclaimed')
      throw new ClaimPeriodEndedError();
    return { id, status: current.status === 'paid' ? 'paid' : 'pending' };
  }
}
