import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CreateXCardResponse, XCard } from '../../types/x-card';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { SlidingWindowLimiter } from '../common/rate-limit';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import {
  XApiBusyError,
  XApiClient,
  XApiNotFoundError,
  type XProfile,
} from './x-api.client';
import { XCardRepository, type XCardRow } from './x-card.repository';
import {
  cleanCopy,
  LABEL_MAX,
  rankPicks,
  type CatalogStock,
} from './x-card.scoring';
import { XCardTagger } from './x-card.tagger';

export const X_API_CLIENT = Symbol('X_API_CLIENT');

/** A card is reused for this long; making a new one reads (and pays for) posts again. */
export const CARD_REUSE_MS = 30 * 24 * 60 * 60_000;
/** New cards per Oren account per day, on top of the global daily limit. */
export const CARDS_PER_USER_PER_DAY = 2;
// The tagger lists every ticker twice as a strict-schema enum; OpenAI allows 1,000 enum values in all.
const CATALOG_LIMIT = 400;
const ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;

@Injectable()
export class XCardService {
  private readonly logger = new Logger(XCardService.name);
  private readonly perUser = new SlidingWindowLimiter(
    CARDS_PER_USER_PER_DAY,
    24 * 60 * 60_000,
  );
  private readonly inFlight = new Map<string, Promise<CreateXCardResponse>>();

  constructor(
    private readonly auth: PrivyWalletAuth,
    private readonly cards: XCardRepository,
    private readonly catalog: StockCatalogRepository,
    private readonly tagger: XCardTagger,
    @Inject(X_API_CLIENT) private readonly x: XApiClient | null,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** The signed-in user's current card, and whether X is linked. */
  async mine(
    authorization: string | undefined,
  ): Promise<{ xLinked: boolean; card?: XCard }> {
    const { x } = await this.auth.requireXAccount(authorization);
    if (!x) return { xLinked: false };
    const row = await this.cards.findActiveByXUser(x.subject);
    return row ? { xLinked: true, card: toCard(row) } : { xLinked: true };
  }

  async create(
    authorization: string | undefined,
  ): Promise<CreateXCardResponse> {
    if (!this.x || !this.tagger.available) return { status: 'unavailable' };
    const { userId, x } = await this.auth.requireXAccount(authorization);
    if (!x) return { status: 'link_x' };

    const existing = await this.cards.findActiveByXUser(x.subject);
    if (existing && Date.now() - existing.createdAt.getTime() < CARD_REUSE_MS)
      return { status: 'ready', card: toCard(existing) };

    // Double clicks and two tabs share one read of X.
    const running = this.inFlight.get(x.subject);
    if (running) return running;
    const request = this.build(userId, x.subject);
    this.inFlight.set(x.subject, request);
    try {
      return await request;
    } finally {
      this.inFlight.delete(x.subject);
    }
  }

  async get(id: string): Promise<XCard> {
    const row = ID_PATTERN.test(id)
      ? await this.cards.findActive(id)
      : undefined;
    if (!row) throw new NotFoundException('Card not found');
    return toCard(row);
  }

  async remove(authorization: string | undefined, id: string) {
    const { userId } = await this.auth.requireXAccount(authorization);
    if (!ID_PATTERN.test(id) || !(await this.cards.deleteOwned(id, userId)))
      throw new NotFoundException('Card not found');
    return { ok: true as const };
  }

  private async build(
    userId: string,
    xUserId: string,
  ): Promise<CreateXCardResponse> {
    if (
      (await this.cards.countSince(startOfUtcDay())) >=
      this.env.X_CARD_DAILY_LIMIT
    )
      return { status: 'busy' };
    if (this.perUser.hit(userId)) return { status: 'busy' };

    let profile: XProfile;
    let posts: Awaited<ReturnType<XApiClient['originalPosts']>>;
    try {
      profile = await this.x!.profile(xUserId);
      if (profile.protected) return { status: 'no_posts' };
      posts = await this.x!.originalPosts(xUserId, this.env.X_CARD_POSTS);
    } catch (error) {
      if (error instanceof XApiNotFoundError) return { status: 'no_posts' };
      this.logger.warn(
        `X card read failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return error instanceof XApiBusyError
        ? { status: 'busy' }
        : { status: 'unavailable' };
    }
    if (!posts.length && !profile.description.trim())
      return { status: 'no_posts' };

    const stocks = await this.tradableStocks();
    const tagging = await this.tagger.tag(profile.description, posts, stocks);
    if (!tagging) return { status: 'busy' };
    const picks = rankPicks(tagging, stocks, posts.length);
    if (!picks.length) return { status: 'no_match' };

    const row = await this.cards.replace({
      id: randomBytes(9).toString('base64url'),
      privyUserId: userId,
      xUserId,
      xUsername: profile.username,
      xName: profile.name,
      avatarUrl: profile.avatarUrl ?? null,
      label: cleanCopy(tagging.label, LABEL_MAX) ?? null,
      picks,
      postsRead: posts.length,
    });
    return { status: 'ready', card: toCard(row) };
  }

  private async tradableStocks(): Promise<CatalogStock[]> {
    const { items } = await this.catalog.listPage(0, CATALOG_LIMIT);
    const seen = new Set<string>();
    return items.flatMap((item) => {
      if (!item.ticker || seen.has(item.ticker)) return [];
      seen.add(item.ticker);
      return [
        {
          assetId: item.id,
          ticker: item.ticker,
          name: item.name,
          ...(item.logo ? { logo: item.logo } : {}),
        },
      ];
    });
  }
}

export function toCard(row: XCardRow): XCard {
  return {
    id: row.id,
    number: row.serial,
    username: row.xUsername,
    name: row.xName,
    ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
    ...(row.label ? { label: row.label } : {}),
    picks: row.picks.map(({ assetId, ticker, name, logo, theme, posts }) => ({
      assetId,
      ticker,
      name,
      ...(logo ? { logo } : {}),
      ...(theme ? { theme } : {}),
      posts,
    })),
    postsRead: row.postsRead,
    createdAt: row.createdAt.toISOString(),
  };
}

function startOfUtcDay(now = new Date()) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}
