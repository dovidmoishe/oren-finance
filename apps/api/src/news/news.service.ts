import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import type { Equity } from '../../types/equity';
import type { MarketNewsItem, NewsContext, NewsFeed } from '../../types/news';
import { NEWS_TTL_MS } from '../config/constants';
import { PortfolioService } from '../portfolio/portfolio.service';
import { TokensService } from '../tokens/tokens.service';
import { NewsRepository } from './news.repository';
import { matchesStock } from './news-relevance';
import { EquityNewsService } from './equity-news.service';

const DEFAULT_NEWS_LIMIT = 10;
const MAX_NEWS_LIMIT = 25;
const DEFAULT_LIMIT_PER_ASSET = 3;

@Injectable()
export class NewsService {
  private readonly logger = new Logger(NewsService.name);

  constructor(
    private readonly tokens: TokensService,
    private readonly portfolio: PortfolioService,
    private readonly repository: NewsRepository,
    @Optional() private readonly equityNews?: EquityNewsService,
  ) {}

  async getEquityNews(
    assetId: string,
    options?: { limit?: number },
  ): Promise<NewsFeed> {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) {
      throw new BadRequestException('assetId is required');
    }

    const equity = await this.tokens.getStock(normalizedAssetId);
    const limit = clampLimit(options?.limit);
    const [primary, secondary] = await Promise.all([
      this.getCachedOrFetch(normalizedAssetId, limit, equity),
      // The secondary feed only adds coverage; the primary feed stands alone.
      this.equityNews
        ?.getNews(equity.ticker)
        .catch((error: unknown) =>
          this.logFailure('Equity news fetch failed', equity.id, error),
        ) ?? Promise.resolve([]),
    ]);
    const seen = new Set<string>();
    const items = filterNewsForEquity(
      sortNewestFirst([...primary, ...secondary]),
      equity,
    )
      .filter((item) => {
        const key = item.url ?? item.headline.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, limit);

    return { assetId: normalizedAssetId, items };
  }

  async getMarketNews(options?: { limit?: number }): Promise<NewsFeed> {
    const items = await this.getCachedOrFetch(
      undefined,
      clampLimit(options?.limit),
    );
    return { items };
  }

  async getRecentNews(
    assetIds: string[],
    options?: { limitPerAsset?: number },
  ): Promise<MarketNewsItem[]> {
    const limitPerAsset = clampLimit(
      options?.limitPerAsset ?? DEFAULT_LIMIT_PER_ASSET,
    );
    const uniqueAssetIds = unique(assetIds.map((assetId) => assetId.trim()));
    const feeds = await Promise.all(
      uniqueAssetIds.map((assetId) =>
        this.getEquityNews(assetId, { limit: limitPerAsset }),
      ),
    );

    return sortNewestFirst(feeds.flatMap((feed) => feed.items));
  }

  async getNewsContextForAgent(input: {
    walletAddress?: string;
    assetIds?: string[];
    limitPerAsset?: number;
    maxItems?: number;
  }): Promise<NewsContext> {
    let assetIds = unique(
      (input.assetIds ?? []).map((assetId) => assetId.trim()).filter(Boolean),
    );

    if (assetIds.length === 0 && input.walletAddress) {
      const portfolio = await this.portfolio.getPortfolio(input.walletAddress);
      assetIds = unique(
        portfolio.positions.map((position) => position.assetId),
      );
    }

    const items = await this.getRecentNews(assetIds, {
      limitPerAsset: input.limitPerAsset,
    });
    const maxItems = clampLimit(input.maxItems);

    return {
      assetIds,
      items: items.slice(0, maxItems),
      generatedAt: new Date(),
    };
  }

  private async getCachedOrFetch(
    assetId: string | undefined,
    limit: number,
    equity?: Equity,
  ): Promise<MarketNewsItem[]> {
    const now = new Date();
    // The news cache is optional; on a read failure fetch live.
    const cached = await this.repository
      .listFresh(assetId, now, limit)
      .catch((error: unknown) =>
        this.logFailure('News cache read failed', assetId, error),
      );
    const cachedItems = filterNewsForEquity(cached, equity);
    if (cachedItems.length > 0) return cachedItems;

    const fetched = filterNewsForEquity(
      // A provider outage shows an empty feed rather than failing the page.
      sortNewestFirst(
        await this.tokens
          .getNews(assetId)
          .catch((error: unknown) =>
            this.logFailure('Tokens news fetch failed', assetId, error),
          ),
      ),
      equity,
    );
    try {
      await this.repository.replaceScope(
        assetId,
        fetched,
        new Date(now.getTime() + NEWS_TTL_MS),
      );
    } catch (error) {
      // Public news remains readable when the cache database is unavailable.
      this.logFailure('News cache write failed', assetId, error);
    }

    return fetched.slice(0, limit);
  }

  private logFailure(
    message: string,
    assetId: string | undefined,
    error: unknown,
  ): MarketNewsItem[] {
    this.logger.warn(
      `${message}: assetId=${assetId ?? 'market'} error=${error instanceof Error ? error.name : 'Error'}`,
    );
    return [];
  }
}

export function clampLimit(limit: unknown): number {
  const value =
    typeof limit === 'number'
      ? limit
      : typeof limit === 'string'
        ? Number(limit)
        : DEFAULT_NEWS_LIMIT;
  if (!Number.isFinite(value)) return DEFAULT_NEWS_LIMIT;
  return Math.min(MAX_NEWS_LIMIT, Math.max(1, Math.round(value)));
}

export function sortNewestFirst(items: MarketNewsItem[]): MarketNewsItem[] {
  return [...items].sort(
    (a, b) => b.publishedAt.getTime() - a.publishedAt.getTime(),
  );
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function filterNewsForEquity(
  items: MarketNewsItem[],
  equity?: Equity,
): MarketNewsItem[] {
  if (!equity) return items;

  return items.filter((item) =>
    matchesStock(item, {
      assetId: equity.id,
      ticker: equity.ticker,
      name: equity.name,
    }),
  );
}
