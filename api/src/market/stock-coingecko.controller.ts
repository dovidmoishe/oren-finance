import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { GetStockCoinGeckoResponse } from '../../types';
import { Public } from '../auth/public.decorator';
import { StockCoinGeckoService } from './stock-coingecko.service';

// Public market data: CoinGecko's price for a stock's token, like the stock catalog.
@Public()
@Controller('stocks')
export class StockCoinGeckoController {
  constructor(private readonly coingecko: StockCoinGeckoService) {}

  @Get(':assetId/coingecko')
  async quote(
    @Param('assetId') assetId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GetStockCoinGeckoResponse> {
    const quote = await this.coingecko.quote(assetId);
    response.setHeader(
      'Cache-Control',
      'public, max-age=60, stale-while-revalidate=120',
    );
    return quote;
  }
}
