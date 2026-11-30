import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreateXCardResponse,
  XCard,
  XCardAction,
} from '../../types/x-card';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { SlidingWindowLimiter } from '../common/rate-limit';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import {
  largeAvatar,
  XApiBusyError,
  XApiClient,
  XApiNotFoundError,
  type XProfile,
} from './x-api.client';
import { XCreditMonitor } from './x-card.credits';
import {
  interestLabel,
  interestPicks,
  parseInterests,
} from './x-card.interests';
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
/** New cards per Oren account per day; stops delete-and-remake loops from burning credits. */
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
    private readonly credits: XCreditMonitor,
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

  /**
   * Makes a card from the linked X account's posts. An interests card is replaced by a
   * posts card when X can be read; when it can't, the interests card stays.
   */
  async create(
    authorization: string | undefined,
    body?: unknown,
  ): Promise<CreateXCardResponse> {
    if (!this.x || !this.tagger.available) return { status: 'unavailable' };
    const { userId, x } = await this.auth.requireXAccount(authorization);
    if (!x) return { status: 'link_x' };

    const existing = await this.cards.findActiveByXUser(x.subject);
    if (
      existing?.source === 'posts' &&
      Date.now() - existing.createdAt.getTime() < CARD_REUSE_MS
    )
      return { status: 'ready', card: toCard(existing) };

    // Double clicks and two tabs share one read of X.
    const running = this.inFlight.get(x.subject);
    if (running) return running;
    const request = this.build(userId, x.subject, referral(body)).then(
      (result) =>
        result.status === 'busy' && existing
          ? ({ status: 'ready', card: toCard(existing) } as const)
          : result,
    );
    this.inFlight.set(x.subject, request);
    try {
      return await request;
    } finally {
      this.inFlight.delete(x.subject);
    }
  }

  /** The free card: three picked interests, no X read. Needs X linked for the name and picture. */
  async createFromInterests(
    authorization: string | undefined,
    body: unknown,
  ): Promise<CreateXCardResponse> {
    const interests = parseInterests(
      (body as { interests?: unknown } | null)?.interests,
    );
    if (!interests) throw new BadRequestException('Pick three interests.');
    const { userId, x } = await this.auth.requireXAccount(authorization);
    if (!x?.username) return { status: 'link_x' };

    const existing = await this.cards.findActiveByXUser(x.subject);
    if (
      existing?.source === 'posts' &&
      Date.now() - existing.createdAt.getTime() < CARD_REUSE_MS
    )
      return { status: 'ready', card: toCard(existing) };
    if (this.perUser.hit(userId)) return { status: 'busy' };

    const picks = interestPicks(interests, await this.tradableStocks());
    if (!picks.length) return { status: 'no_match' };
    const row = await this.cards.replace({
      id: randomBytes(9).toString('base64url'),
      privyUserId: userId,
      xUserId: x.subject,
      xUsername: x.username,
      xName: x.name ?? x.username,
      avatarUrl: largeAvatar(x.pictureUrl) ?? null,
      label: interestLabel(interests),
      picks,
      postsRead: 0,
      source: 'interests',
      referredBy: await this.referrer(referral(body), x.subject),
    });
    return { status: 'ready', card: toCard(row) };
  }

  /** Counts a share-button click. Public: it only increments a counter on the card. */
  async recordAction(id: string, body: unknown) {
    const action = (body as { action?: unknown } | null)?.action;
    if (!ID_PATTERN.test(id) || !isAction(action))
      throw new BadRequestException('Unknown card action');
    if (!(await this.cards.recordAction(id, action)))
      throw new NotFoundException('Card not found');
    return { ok: true as const };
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
    ref: string | undefined,
  ): Promise<CreateXCardResponse> {
    if (this.perUser.hit(userId)) return { status: 'busy' };

    let profile: XProfile;
    let posts: Awaited<ReturnType<XApiClient['originalPosts']>> = [];
    try {
      profile = await this.x!.profile(xUserId);
      void this.credits.record(1, 0);
      if (profile.protected) return { status: 'no_posts' };
      posts = await this.x!.originalPosts(xUserId, this.env.X_CARD_POSTS);
      void this.credits.record(0, posts.length);
    } catch (error) {
      if (error instanceof XApiNotFoundError) return { status: 'no_posts' };
      this.logger.warn(
        `X card read failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (error instanceof XApiBusyError && error.outOfCredits)
        void this.credits.exhausted();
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
      source: 'posts',
      referredBy: await this.referrer(ref, xUserId),
    });
    return { status: 'ready', card: toCard(row) };
  }

  /** The card that sent this person here, if it's real and not their own. */
  private async referrer(
    ref: string | undefined,
    xUserId: string,
  ): Promise<string | null> {
    if (!ref) return null;
    const card = await this.cards.findActive(ref);
    return card && card.xUserId !== xUserId ? card.id : null;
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
    source: row.source,
    postsRead: row.postsRead,
    createdAt: row.createdAt.toISOString(),
  };
}

function referral(body: unknown): string | undefined {
  const ref = (body as { ref?: unknown } | null)?.ref;
  return typeof ref === 'string' && ID_PATTERN.test(ref) ? ref : undefined;
}

const ACTIONS: readonly XCardAction[] = ['post', 'share', 'download', 'copy'];
function isAction(value: unknown): value is XCardAction {
  return ACTIONS.includes(value as XCardAction);
}
