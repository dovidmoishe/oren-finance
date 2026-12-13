import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CoinGeckoModule } from '../coingecko/coingecko.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { IntelligenceModule } from '../intelligence/intelligence.module';
import { TokensModule } from '../tokens/tokens.module';
import { MarketService } from './market.service';
import { LandingMarketService } from './landing-market.service';
import { MarketsController } from './markets.controller';
import { StocksController } from './stocks.controller';
import { StockCoinGeckoController } from './stock-coingecko.controller';
import { StockCoinGeckoService } from './stock-coingecko.service';
import { TokenResearchService } from './token-research.service';
import {
  MarketCalendarController,
  MarketHoursController,
} from './calendar/market-calendar.controller';
import { MarketCalendarService } from './calendar/market-calendar.service';
import { MarketDayRecapService } from './calendar/market-day-recap.service';
import { EquityNewsService } from '../news/equity-news.service';
import { MarketEventsRepository } from './calendar/market-events.repository';
import { MarketEventsWorker } from './calendar/market-events.worker';
import { UsEquityCalendarService } from './calendar/us-equity-calendar.service';

@Module({
  imports: [
    TokensModule,
    IntelligenceModule,
    AuthModule,
    PreferencesModule,
    CoinGeckoModule,
  ],
  controllers: [
    StocksController,
    StockCoinGeckoController,
    MarketsController,
    MarketHoursController,
    MarketCalendarController,
  ],
  providers: [
    MarketService,
    StockCoinGeckoService,
    TokenResearchService,
    LandingMarketService,
    UsEquityCalendarService,
    MarketEventsRepository,
    MarketCalendarService,
    MarketDayRecapService,
    // Stateless Yahoo ticker feed; a local instance avoids importing NewsModule.
    EquityNewsService,
    MarketEventsWorker,
  ],
  exports: [
    MarketService,
    TokenResearchService,
    UsEquityCalendarService,
    MarketEventsRepository,
    MarketCalendarService,
    MarketDayRecapService,
  ],
})
export class MarketModule {}
