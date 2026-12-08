import { Module } from '@nestjs/common';
import { RewardsController } from './rewards.controller';
import { RewardsRepository } from './rewards.repository';
import { RewardsService } from './rewards.service';

/** The weekly stock bonus routes. Payouts run in the separate rewards worker. */
@Module({
  controllers: [RewardsController],
  providers: [RewardsRepository, RewardsService],
})
export class RewardsModule {}
