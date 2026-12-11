import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AgentLoopModule } from '../agent-loop/agent-loop.module';
import { AuthModule } from '../auth/auth.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { AgentController } from './agent.controller';
import { AgentRepository } from './agent.repository';
import { AgentService } from './agent.service';
import { AgentModelsController } from './models/agent-models.controller';
import { AgentModelsModule } from './models/agent-models.module';
import { AgentToolsModule } from './tools/agent-tools.module';

@Module({
  imports: [
    AuthModule,
    AdminModule,
    PortfolioModule,
    AgentToolsModule,
    AgentLoopModule,
    AgentModelsModule,
  ],
  controllers: [AgentController, AgentModelsController],
  providers: [AgentRepository, AgentService],
  exports: [AgentService, AgentModelsModule, AgentToolsModule],
})
export class AgentModule {}
