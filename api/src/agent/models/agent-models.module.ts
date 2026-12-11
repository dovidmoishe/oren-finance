import { Module } from '@nestjs/common';
import { AgentLoopModule } from '../../agent-loop/agent-loop.module';
import { AgentUsageLimit } from '../../common/rate-limit';
import { AgentModelRepository } from './agent-model.repository';
import { AgentModelService } from './agent-models.service';

/**
 * The model catalog and each user's chosen model, on their own so chat and
 * strategies (the Watcher) share one choice without importing each other.
 * `AgentUsageLimit` lives here because the model service reads it; it stays
 * one instance for the whole app.
 */
@Module({
  imports: [AgentLoopModule],
  providers: [AgentModelRepository, AgentUsageLimit, AgentModelService],
  exports: [AgentModelService, AgentUsageLimit],
})
export class AgentModelsModule {}
