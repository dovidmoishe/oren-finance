import { Module } from '@nestjs/common';
import { openAiClientProvider } from '../agent/openai.provider';
import { AlchemyModule } from '../alchemy/alchemy.module';
import { AuthModule } from '../auth/auth.module';
import { ExecutionModule } from '../execution/execution.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { TokensModule } from '../tokens/tokens.module';
import { WrappedController } from './wrapped.controller';
import { WrappedLookupService } from './wrapped-lookup.service';
import { WrappedPersonaWriter } from './wrapped.persona-writer';
import { WrappedPrices } from './wrapped.prices';
import { WrappedRepository } from './wrapped.repository';
import { WrappedScanner } from './wrapped.scanner';
import { WrappedService } from './wrapped.service';

@Module({
  imports: [
    AuthModule,
    AlchemyModule,
    TokensModule,
    PortfolioModule,
    ExecutionModule,
  ],
  controllers: [WrappedController],
  providers: [
    openAiClientProvider,
    WrappedRepository,
    WrappedScanner,
    WrappedService,
    WrappedLookupService,
    WrappedPrices,
    WrappedPersonaWriter,
  ],
})
export class WrappedModule {}
