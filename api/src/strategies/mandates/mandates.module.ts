import { Module } from '@nestjs/common';
import { StrategiesModule } from '../strategies.module';
import { MandateAuthority } from './mandate-authority';
import { MandateReaperWorker } from './mandate-reaper.worker';
import { MandatesController } from './mandates.controller';
import { MandateJobRepository } from './mandate-jobs.repository';
import { MandateRepository } from './mandates.repository';
import { MandateService } from './mandates.service';

/**
 * Versioned paper and research mandates (A3). Exports `MandateAuthority`,
 * the one way a worker gets permission to run a job under a mandate.
 */
@Module({
  imports: [StrategiesModule],
  controllers: [MandatesController],
  providers: [
    MandateRepository,
    MandateJobRepository,
    MandateService,
    MandateAuthority,
    MandateReaperWorker,
  ],
  exports: [MandateAuthority, MandateService],
})
export class MandatesModule {}
