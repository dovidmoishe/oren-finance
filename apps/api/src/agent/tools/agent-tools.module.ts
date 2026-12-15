import { Module } from '@nestjs/common';
import { PaidProviderToolBudget } from '../../common/rate-limit';
import { DripModule } from '../../drip/drip.module';
import { ExecutionModule } from '../../execution/execution.module';
import { HoldersModule } from '../../holders/holders.module';
import { IntelligenceModule } from '../../intelligence/intelligence.module';
import { MarketModule } from '../../market/market.module';
import { NewsModule } from '../../news/news.module';
import { PortfolioModule } from '../../portfolio/portfolio.module';
import { ResearchModule } from '../../research/research.module';
import { SocialModule } from '../../social/social.module';
import { StrategiesModule } from '../../strategies/strategies.module';
import { VaultModule } from '../../vault/vault.module';
import { CompanyBriefService } from '../company-brief.service';
import { openAiClientProvider } from '../openai.provider';
import { agentToolProviders } from './agent-tool.providers';
import { AgentToolRegistry } from './agent-tool.registry';

/** The agent's tools and the domain modules they call. */
@Module({
  imports: [
    DripModule,
    ExecutionModule,
    HoldersModule,
    IntelligenceModule,
    MarketModule,
    NewsModule,
    PortfolioModule,
    ResearchModule,
    SocialModule,
    StrategiesModule,
    VaultModule,
  ],
  providers: [
    openAiClientProvider,
    CompanyBriefService,
    PaidProviderToolBudget,
    ...agentToolProviders,
    AgentToolRegistry,
  ],
  exports: [AgentToolRegistry],
})
export class AgentToolsModule {}
