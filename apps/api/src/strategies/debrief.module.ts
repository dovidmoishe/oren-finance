import { Module } from '@nestjs/common';
import { StrategyDebriefRepository } from './debrief.repository';

/** The debrief's read of strategy runs, small enough for the notification worker. */
@Module({
  providers: [StrategyDebriefRepository],
  exports: [StrategyDebriefRepository],
})
export class StrategyDebriefModule {}
