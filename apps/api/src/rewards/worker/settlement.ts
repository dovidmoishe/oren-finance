import { Logger } from '@nestjs/common';
import type { RewardsCampaignSettings } from '../../config/rewards-worker-env';
import { weekOf } from '../ranking';
import type { RewardsWorkerRepository } from './rewards-worker.repository';

/** Opens each new week with the approved mints and settles closed ones. */
export class RewardsSettlement {
  private readonly logger = new Logger(RewardsSettlement.name);

  constructor(
    private readonly repository: Pick<
      RewardsWorkerRepository,
      'ensureWeeks' | 'unsettledWeeksBefore' | 'settle'
    >,
    private readonly campaign: RewardsCampaignSettings,
  ) {}

  async run(now = new Date()): Promise<void> {
    const current = weekOf(now);
    await this.repository.ensureWeeks(
      this.campaign.firstWeek,
      current,
      this.campaign.mints,
    );
    for (const week of await this.repository.unsettledWeeksBefore(current)) {
      const result = await this.repository.settle(week, now.getTime());
      if (result)
        this.logger.log(
          `Reward week checked: week=${week.toISOString()} result="${result}"`,
        );
    }
  }
}
