import { Controller, Get, Header, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import type {
  GetMarketOpportunitiesResponse,
  GetMarketTrendingResponse,
} from '../../types/api';
import type { MarketForYouResponse } from '../../types/equity';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { Public } from '../auth/public.decorator';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { IntelligenceService } from '../intelligence/intelligence.service';
import { MarketService } from './market.service';
import { LandingMarketService } from './landing-market.service';

class OpportunitiesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  minScore?: number;
}

@Controller('markets')
export class MarketsController {
  constructor(
    private readonly market: MarketService,
    private readonly intelligence: IntelligenceService,
    private readonly preferences: PreferencesRepository,
    private readonly landing: LandingMarketService,
  ) {}

  @Get('for-you')
  @Header('Cache-Control', 'private, no-store')
  async forYou(
    @CurrentSession() session: AuthSession,
  ): Promise<MarketForYouResponse> {
    return this.market.getForYou(
      await this.preferences.getSectors(session.userId),
    );
  }

  // Public market data: trending stocks.
  @Public()
  @Get('trending')
  trending(): Promise<GetMarketTrendingResponse> {
    return this.market.getTrending();
  }

  // Public market data: the signed-out landing page snapshot.
  @Public()
  @Get('landing-snapshot')
  landingSnapshot() {
    return this.landing.getSnapshot();
  }

  // Public market data: deterministic opportunity scores.
  @Public()
  @Get('opportunities')
  opportunities(
    @Query() query: OpportunitiesQueryDto,
  ): Promise<GetMarketOpportunitiesResponse> {
    return this.intelligence.getOpportunities({
      limit: query.limit,
      minScore: query.minScore,
    });
  }
}
