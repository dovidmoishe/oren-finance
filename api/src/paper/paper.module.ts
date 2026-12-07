import { Module } from '@nestjs/common';
import { TokensModule } from '../tokens/tokens.module';
import { JupiterClient } from '../execution/jupiter/jupiter.client';
import { JupiterClientModule } from '../execution/jupiter/jupiter-client.module';
import { PAPER_QUOTES, type PaperQuotes } from './quotes';
import { PaperController } from './paper.controller';
import { PaperRepository } from './paper.repository';
import { PaperService } from './paper.service';
import { MarketModule } from '../market/market.module';
import { MarketBenchmark } from './market-benchmark';
import { MarketBenchmarkReport } from './market-benchmark.report';
import { MarketBenchmarkRepository } from './market-benchmark.repository';
import { MarketScanner } from './market-scan';
import { openAiClientProvider } from '../agent/openai.provider';
import { PaperResearchAgent } from './paper-research';
import { PaperWorker } from './paper.worker';
import {
  PreviewBenchmark,
  PreviewBenchmarkController,
} from './preview-benchmark';

@Module({
  imports: [TokensModule, JupiterClientModule, MarketModule],
  controllers: [PaperController, PreviewBenchmarkController],
  providers: [
    MarketBenchmark,
    MarketBenchmarkRepository,
    MarketBenchmarkReport,
    MarketScanner,
    openAiClientProvider,
    PaperResearchAgent,
    PaperRepository,
    PaperService,
    PaperWorker,
    PreviewBenchmark,
    {
      provide: PAPER_QUOTES,
      inject: [JupiterClient],
      useFactory: (client: JupiterClient): PaperQuotes => ({
        getQuote: (params) => client.getQuote(params),
      }),
    },
  ],
})
export class PaperModule {}
