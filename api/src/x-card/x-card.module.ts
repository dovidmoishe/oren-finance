import { Module } from '@nestjs/common';
import { ClientLimitModule } from '../abuse/client-limit.module';
import { openAiClientProvider } from '../agent/openai.provider';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { ExecutionModule } from '../execution/execution.module';
import { SenviokModule } from '../senviok/senviok.module';
import { TokensModule } from '../tokens/tokens.module';
import { XApiClient } from './x-api.client';
import { XCardBasketController } from './x-card-basket.controller';
import { XCardBasketRepository } from './x-card-basket.repository';
import { XCardBasketService } from './x-card-basket.service';
import { XCardController } from './x-card.controller';
import { XCreditMonitor } from './x-card.credits';
import { X_API_CLIENT, XCardReader } from './x-card.reader';
import { XCardRepository } from './x-card.repository';
import { XCardReportRepository } from './x-card-report.repository';
import { XCardService } from './x-card.service';
import { XCardWallRepository } from './x-card-wall.repository';
import { XCardWallService } from './x-card-wall.service';
import { XCardTagger } from './x-card.tagger';
import { XCardWeigher } from './x-card.weigher';
import { XCreditRepository } from './x-credit.repository';

@Module({
  imports: [TokensModule, SenviokModule, ExecutionModule, ClientLimitModule],
  controllers: [XCardController, XCardBasketController],
  providers: [
    openAiClientProvider,
    {
      provide: X_API_CLIENT,
      inject: [APP_ENV],
      useFactory: (env: AppEnv) =>
        env.X_API_BEARER_TOKEN ? new XApiClient(env.X_API_BEARER_TOKEN) : null,
    },
    XCardRepository,
    XCardReportRepository,
    XCardWallRepository,
    XCardWallService,
    XCreditRepository,
    XCreditMonitor,
    XCardTagger,
    XCardReader,
    XCardService,
    XCardWeigher,
    XCardBasketRepository,
    XCardBasketService,
  ],
  exports: [XCardReportRepository, XCreditMonitor, XCardBasketRepository],
})
export class XCardModule {}
