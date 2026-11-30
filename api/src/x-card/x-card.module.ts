import { Module } from '@nestjs/common';
import { openAiClientProvider } from '../agent/openai.provider';
import { AuthModule } from '../auth/auth.module';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { SenviokModule } from '../senviok/senviok.module';
import { TokensModule } from '../tokens/tokens.module';
import { XApiClient } from './x-api.client';
import { XCardController } from './x-card.controller';
import { XCreditMonitor } from './x-card.credits';
import { XCardRepository } from './x-card.repository';
import { X_API_CLIENT, XCardService } from './x-card.service';
import { XCardTagger } from './x-card.tagger';

@Module({
  imports: [AuthModule, TokensModule, SenviokModule],
  controllers: [XCardController],
  providers: [
    openAiClientProvider,
    {
      provide: X_API_CLIENT,
      inject: [APP_ENV],
      useFactory: (env: AppEnv) =>
        env.X_API_BEARER_TOKEN ? new XApiClient(env.X_API_BEARER_TOKEN) : null,
    },
    XCardRepository,
    XCreditMonitor,
    XCardTagger,
    XCardService,
  ],
  exports: [XCardRepository, XCreditMonitor],
})
export class XCardModule {}
