import { APP_GUARD } from '@nestjs/core';
import { PreviewGuard } from './common/preview.guard';
import { RateLimitGuard } from './common/rate-limit';
import { AuthModule } from './auth/auth.module';
import { SessionGuard } from './auth/session.guard';
import { Module } from '@nestjs/common';
import { PaperModule } from './paper/paper.module';
import { StrategiesModule } from './strategies/strategies.module';
import { MandatesModule } from './strategies/mandates/mandates.module';
import { AlchemyModule } from './alchemy/alchemy.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { AgentModule } from './agent/agent.module';
import { CommonModule } from './common/common.module';
import { JobsModule } from './common/jobs/jobs.module';
import { ConfigModule } from './config/config.module';
import { LoggingModule } from './common/logging/logging.module';
import { DatabaseModule } from './database/database.module';
import { ExecutionModule } from './execution/execution.module';
import { FeedbackModule } from './feedback/feedback.module';
import { AdminModule } from './admin/admin.module';
import { HealthModule } from './health/health.module';
import { IntelligenceModule } from './intelligence/intelligence.module';
import { MarketModule } from './market/market.module';
import { McpModule } from './mcp/mcp.module';
import { NewsModule } from './news/news.module';
import { PortfolioModule } from './portfolio/portfolio.module';
import { GloamPartnerModule } from './private-balance/gloam-partner';
import { PrivateBalanceModule } from './private-balance/private-balance.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PreferencesModule } from './preferences/preferences.module';
import { ResearchModule } from './research/research.module';
import { SenviokModule } from './senviok/senviok.module';
import { SocialModule } from './social/social.module';
import { TokensModule } from './tokens/tokens.module';
import { VaultModule } from './vault/vault.module';
import { WaitlistModule } from './waitlist/waitlist.module';
import { CommunityModule } from './community/community.module';
import { WrappedModule } from './wrapped/wrapped.module';
import { TelegramModule } from './telegram/telegram.module';
import { XCardModule } from './x-card/x-card.module';
import { ClientLimitModule } from './abuse/client-limit.module';

@Module({
  providers: [
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: PreviewGuard },
    // Authenticated by default; routes opt out with @Public().
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  imports: [
    ConfigModule,
    LoggingModule,
    DatabaseModule,
    CommonModule,
    JobsModule,
    AuthModule,
    TokensModule,
    AlchemyModule,
    AnalyticsModule,
    HealthModule,
    PortfolioModule,
    PaperModule,
    StrategiesModule,
    TelegramModule,
    MandatesModule,
    ResearchModule,
    PreferencesModule,
    NotificationsModule,
    IntelligenceModule,
    MarketModule,
    NewsModule,
    ExecutionModule,
    SocialModule,
    AgentModule,
    SenviokModule,
    VaultModule,
    GloamPartnerModule,
    PrivateBalanceModule,
    FeedbackModule,
    AdminModule,
    WaitlistModule,
    CommunityModule,
    WrappedModule,
    McpModule,
    XCardModule,
    // Here too, so its hourly prune runs whichever features adopt it.
    ClientLimitModule,
  ],
})
export class AppModule {}
