import { BadRequestException, Injectable } from '@nestjs/common';
import { MarketService } from '../../market/market.service';

/** Resolves the model's asset id or ticker to a canonical stock. */
@Injectable()
export class AgentStockResolver {
  constructor(private readonly market: MarketService) {}

  async resolve(assetIdOrTicker: string) {
    const value = assetIdOrTicker.trim();
    try {
      return await this.market.getStock(value);
    } catch {
      // Documented fallback: the model often passes a ticker or company name
      // rather than an asset id, so a failed direct lookup falls back to search.
      // A search with no match throws its own "Unknown stock" error.
      const results = await this.market.searchStocks(value);
      const match =
        results.find(
          (item) => item.ticker.toLowerCase() === value.toLowerCase(),
        ) ?? results[0];
      if (!match) {
        throw new BadRequestException(`Unknown stock: ${assetIdOrTicker}`);
      }
      return this.market.getStock(match.id);
    }
  }
}
