import { Controller, Get, Param, Query } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import type { GetStockNewsResponse } from '../../types/api';
import { clampLimit, NewsService } from './news.service';
import { Public } from '../auth/public.decorator';

class NewsQueryDto {
  /** Clamped by `clampLimit`; kept a string so bad values fall back, not 400. */
  @IsOptional()
  @IsString()
  limit?: string;
}

// Public market data: news per stock, no user data.
@Public()
@Controller('stocks')
export class NewsController {
  constructor(private readonly news: NewsService) {}

  @Get(':assetId/news')
  getStockNews(
    @Param('assetId') assetId: string,
    @Query() query: NewsQueryDto,
  ): Promise<GetStockNewsResponse> {
    return this.news.getEquityNews(assetId, {
      limit: clampLimit(query.limit),
    });
  }
}
