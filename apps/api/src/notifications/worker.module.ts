import { AgentDebriefService } from './agent-debrief.service';
import { AgentNoteWriter } from './agent-notes';
import { StrategyDebriefModule } from '../strategies/debrief.module';
import { Module } from '@nestjs/common';
import { openAiClientProvider } from '../agent/openai.provider';
import { AlchemyModule } from '../alchemy/alchemy.module';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { DatabaseModule } from '../database/database.module';
import { MarketEventsRepository } from '../market/calendar/market-events.repository';
import { NewsModule } from '../news/news.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { TokensModule } from '../tokens/tokens.module';
import { PricePolling } from './alerts';
import { BriefRepository } from './brief.repository';
import { MorningBrief } from './brief';
import { NotificationsModule } from './notifications.module';
import { ReleaseReminderScan } from './reminders';
import { NotificationWorker } from './worker';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    NotificationsModule,
    AuthModule,
    AlchemyModule,
    NewsModule,
    TokensModule,
    PreferencesModule,
    StrategyDebriefModule,
  ],
  providers: [
    openAiClientProvider,
    // Read-only: the brief shows official releases the API's refresh stored.
    MarketEventsRepository,
    BriefRepository,
    MorningBrief,
    AgentNoteWriter,
    AgentDebriefService,
    PricePolling,
    ReleaseReminderScan,
    NotificationWorker,
  ],
})
export class NotificationWorkerModule {}
