import { Test } from '@nestjs/testing';
import { PaidProviderToolBudget } from '../../common/rate-limit';
import { DripService } from '../../drip/drip.service';
import { ExecutionService } from '../../execution/execution.service';
import { HoldersService } from '../../holders/holders.service';
import { IntelligenceService } from '../../intelligence/intelligence.service';
import { MarketCalendarService } from '../../market/calendar/market-calendar.service';
import { MarketDayRecapService } from '../../market/calendar/market-day-recap.service';
import { MarketService } from '../../market/market.service';
import { TokenResearchService } from '../../market/token-research.service';
import { NewsService } from '../../news/news.service';
import { PortfolioCalendarService } from '../../portfolio/portfolio-calendar.service';
import { PortfolioService } from '../../portfolio/portfolio.service';
import { ResearchService } from '../../research/research.service';
import { SocialService } from '../../social/social.service';
import { VaultService } from '../../vault/vault.service';
import { APP_ENV } from '../../config/constants';
import { StrategyDraftService } from '../../strategies/strategy-drafts.service';
import { StrategyRunStore } from '../../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../../strategies/strategy-versions.store';
import { StrategyWatchStore } from '../../strategies/strategy-watch.store';
import { StrategyTestStore } from '../../strategies/strategy-tests.store';
import { StrategyWhatIfStore } from '../../strategies/strategy-what-if.store';
import { CompanyBriefService } from '../company-brief.service';
import { agentToolProviders } from './agent-tool.providers';
import { AgentToolRegistry } from './agent-tool.registry';
import { agentToolRegistryForTest } from './agent-tool.registry.testing';

describe('agent tool providers', () => {
  it('wires every tool under the token in the order the test registry uses', async () => {
    const drip = { enabledFor: () => true };
    const env = {
      STRATEGY_PAPER_ENABLED: true,
      STRATEGY_USERS: ['did:privy:user'],
    };
    const drafts = { assetUniverse: () => [] };
    const holders = { configured: true };
    const services = [
      ExecutionService,
      IntelligenceService,
      MarketCalendarService,
      MarketDayRecapService,
      MarketService,
      NewsService,
      PortfolioCalendarService,
      PortfolioService,
      ResearchService,
      SocialService,
      VaultService,
      CompanyBriefService,
      StrategyRunStore,
      StrategyVersionStore,
      StrategyWatchStore,
      StrategyTestStore,
      StrategyWhatIfStore,
      TokenResearchService,
    ].map((provide) => ({ provide, useValue: {} }));
    const moduleRef = await Test.createTestingModule({
      providers: [
        ...services,
        { provide: DripService, useValue: drip },
        { provide: APP_ENV, useValue: env },
        { provide: StrategyDraftService, useValue: drafts },
        { provide: HoldersService, useValue: holders },
        PaidProviderToolBudget,
        ...agentToolProviders,
        AgentToolRegistry,
      ],
    }).compile();

    const caller = { userId: 'did:privy:user', walletAddress: 'wallet' };
    const fromNest = moduleRef.get(AgentToolRegistry).getSchemas(caller);
    const fromTest = agentToolRegistryForTest({
      drip,
      research: {},
      companyBrief: {},
      marketCalendar: {},
      marketDayRecap: {},
      holders,
      strategies: { env, drafts },
    }).getSchemas(caller);
    expect(fromNest).toEqual(fromTest);
  });
});
