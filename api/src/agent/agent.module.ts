import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuthModule } from '../auth/auth.module';
import { AgentUsageLimit } from '../common/rate-limit';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { AgentController } from './agent.controller';
import { AgentRepository } from './agent.repository';
import { AgentService } from './agent.service';
import { openAiClientProvider } from './openai.provider';
import { AgentToolsModule } from './tools/agent-tools.module';

@Module({
  imports: [AuthModule, AdminModule, PortfolioModule, AgentToolsModule],
  controllers: [AgentController],
  providers: [
    openAiClientProvider,
    AgentRepository,
    AgentService,
    AgentUsageLimit,
  ],
  exports: [AgentService, AgentUsageLimit, AgentToolsModule],
})
export class AgentModule {}
