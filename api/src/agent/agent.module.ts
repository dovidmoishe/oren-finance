import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AgentLoopModule } from '../agent-loop/agent-loop.module';
import { AuthModule } from '../auth/auth.module';
import { AgentUsageLimit } from '../common/rate-limit';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { AgentController } from './agent.controller';
import { AgentRepository } from './agent.repository';
import { AgentService } from './agent.service';
import { AgentModelRepository } from './models/agent-model.repository';
import { AgentModelsController } from './models/agent-models.controller';
import { AgentModelService } from './models/agent-models.service';
import { AgentToolsModule } from './tools/agent-tools.module';

@Module({
  imports: [
    AuthModule,
    AdminModule,
    PortfolioModule,
    AgentToolsModule,
    AgentLoopModule,
  ],
  controllers: [AgentController, AgentModelsController],
  providers: [
    AgentRepository,
    AgentService,
    AgentUsageLimit,
    AgentModelRepository,
    AgentModelService,
  ],
  exports: [AgentService, AgentUsageLimit, AgentModelService, AgentToolsModule],
})
export class AgentModule {}
