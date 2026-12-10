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
import type { AuthSession } from '../auth/auth-session';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import {
  largeAvatar,
  XApiAuthError,
  XApiBusyError,
  XApiClient,
  XApiNotFoundError,
  unbilled,
} from './x-api.client';
import { utcDayStart, XCreditMonitor, type XReadParts } from './x-card.credits';
import {
  interestLabel,
  interestPicks,
  parseInterests,
} from './x-card.interests';
import {
  TAG_ATTEMPTS_PER_READ,
  XReadMemory,
  type XRead,
  type XReadOutcome,
} from './x-card.read-memory';
import { XCardRepository, type XCardRow } from './x-card.repository';
import {
  cleanCopy,
  LABEL_MAX,
  rankPicks,
  type CatalogStock,
} from './x-card.scoring';
import { XCardTagger } from './x-card.tagger';
import { planForCard } from './x-card.basket-plan';
import { XCardWeigher } from './x-card.weigher';

export const X_API_CLIENT = Symbol('X_API_CLIENT');

/** Who is asking: the verified session's user and the X account linked to it. */
export type XCardCaller = Pick<AuthSession, 'userId' | 'xAccount'>;

/**
 * Paid X reads per Oren account (or X account) per UTC day; stops delete-and-remake
 * loops from burning credits. Counted from `x_api_reads`, so a deploy doesn't reset it.
 */
export const CARDS_PER_USER_PER_DAY = 2;
/**
 * Interests cards per Oren account (or X account) per UTC day, deleted and replaced
 * ones included. They cost nothing, so the limit only stops abuse. Counted from `x_cards`.
 */
export const INTEREST_CARDS_PER_USER_PER_DAY = 10;
// The tagger lists every ticker twice as a strict-schema enum; OpenAI allows 1,000 enum values in all.
const CATALOG_LIMIT = 400;
export const ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;
const ONE_PROFILE: XReadParts = { profiles: 1, posts: 0 };

@Injectable()
export class XCardService {
  private readonly logger = new Logger(XCardService.name);
  /** Paid reads and final answers per X account, so a retry never pays X again. */
  private readonly reads = new XReadMemory();
  /** One card is made or deleted at a time per X account (see `exclusive`). */
  private readonly inFlight = new Map<string, Promise<unknown>>();
  /** Posts requests for an X account, running or waiting: simultaneous ones share one. */
  private readonly postsInFlight = new Map<
    string,
    Promise<CreateXCardResponse>
  >();

  constructor(
    private readonly cards: XCardRepository,
    private readonly catalog: StockCatalogRepository,
    private readonly tagger: XCardTagger,
    private readonly credits: XCreditMonitor,
    @Inject(X_API_CLIENT) private readonly x: XApiClient | null,
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly weigher: XCardWeigher,
  ) {}

  /** The signed-in user's current card, and whether X is linked. */
  async mine(caller: XCardCaller): Promise<{ xLinked: boolean; card?: XCard }> {
    const x = caller.xAccount;
    if (!x) return { xLinked: false };
    const row = await this.cards.findActiveByXUser(x.subject);
    return row ? { xLinked: true, card: toCard(row) } : { xLinked: true };
  }

  /**
   * Makes a card from the linked X account's posts. A posts card, once made, is the
   * account's card for good: asking again returns it without reading X. An interests
   * card is replaced by a posts card when X can be read; when it can't (busy, or
   * cards are switched off), it stays. A no_posts or no_match answer is returned as
   * is, even over an interests card: the web shows why and offers the picker again.
   */
  async create(
    caller: XCardCaller,
    ref?: string,
  ): Promise<CreateXCardResponse> {
    const client = this.tagger.available ? this.x : null;
    const { userId, xAccount: x } = caller;
    if (!x) return { status: client ? 'link_x' : 'unavailable' };
    const xUserId = x.subject;

    const shared = this.postsInFlight.get(xUserId);
    if (shared) return shared;
    const promise = this.exclusive(
      xUserId,
      async (): Promise<CreateXCardResponse> => {
        const existing = await this.cards.findActiveByXUser(xUserId);
        if (existing?.source === 'posts')
          return { status: 'ready', card: toCard(existing) };
        const result: CreateXCardResponse = client
          ? await this.build(client, userId, xUserId, referral(ref))
          : { status: 'unavailable' };
        const xUnreadable =
          result.status === 'busy' || result.status === 'unavailable';
        return xUnreadable && existing
          ? { status: 'ready', card: toCard(existing) }
          : result;
      },
    ).finally(() => {
      if (this.postsInFlight.get(xUserId) === promise)
        this.postsInFlight.delete(xUserId);
    });
    this.postsInFlight.set(xUserId, promise);
    return promise;
  }

  /** The free card: three picked interests, no X read. Needs X linked for the name and picture. */
  async createFromInterests(
    caller: XCardCaller,
    picked: readonly string[],
    ref?: string,
  ): Promise<CreateXCardResponse> {
    const interests = parseInterests(picked);
    if (!interests) throw new BadRequestException('Pick three interests.');
    const { userId, xAccount: x } = caller;
    if (!x?.username) return { status: 'link_x' };
    const { subject: xUserId, username, name, pictureUrl } = x;

    // Waits for a posts card being made for this account, so it can't be replaced.
    return this.exclusive(xUserId, async (): Promise<CreateXCardResponse> => {
      const existing = await this.cards.findActiveByXUser(xUserId);
      if (existing?.source === 'posts')
        return { status: 'ready', card: toCard(existing) };
      // The shared response type has no "limited" status; busy sends the web back to the picker.
      const madeToday = await this.cards.countInterestCardsSince(
        { privyUserId: userId, xUserId },
        utcDayStart(new Date()),
      );
      if (madeToday >= INTEREST_CARDS_PER_USER_PER_DAY)
        return { status: 'busy' };

      const picks = interestPicks(interests, await this.tradableStocks());
      if (!picks.length) return { status: 'no_match' };
      const row = await this.cards.replace({
        id: randomBytes(9).toString('base64url'),
        privyUserId: userId,
        xUserId,
        xUsername: username,
        xName: name ?? username,
        avatarUrl: largeAvatar(pictureUrl) ?? null,
        label: interestLabel(interests),
        picks,
        basket: await this.weigher.weigh(picks, 'interests'),
        postsRead: 0,
        source: 'interests',
        referredBy: await this.referrer(referral(ref), userId, xUserId),
      });
      return { status: 'ready', card: toCard(row) };
    });
  }

  /** Counts a share-button click. Public: it only increments a counter on the card. */
  async recordAction(id: string, action: XCardAction) {
    if (!ID_PATTERN.test(id) || !(await this.cards.recordAction(id, action)))
      throw new NotFoundException('Card not found');
    return { ok: true as const };
  }

  /**
   * The card for a shared link. A link to a replaced card answers with the X account's
   * current card, whose `id` differs from the one asked for.
   */
  async get(id: string): Promise<XCard> {
    const row = ID_PATTERN.test(id) ? await this.cards.findLive(id) : undefined;
    if (!row) throw new NotFoundException('Card not found');
    return toCard(row);
  }

  /**
   * Deletes the X account's current card (asked for by its id or an older one's) and
   * forgets any kept read of that account, so a new card reads X again (and counts
   * toward the daily posts limit). The caller may delete it when they made it or when
   * it belongs to the X account linked to their session. A card being made for that
   * account is finished first, so the delete removes it rather than racing it.
   */
  async remove(caller: XCardCaller, id: string) {
    const account = ID_PATTERN.test(id)
      ? await this.cards.findXUserOf(id)
      : undefined;
    if (!account) throw new NotFoundException('Card not found');
    const owner = {
      privyUserId: caller.userId,
      xUserId: caller.xAccount?.subject,
    };
    const deleted = await this.exclusive(account, async () => {
      const xUserId = await this.cards.deleteOwned(id, owner);
      if (xUserId) this.reads.forget(xUserId);
      return xUserId;
    });
    if (!deleted) throw new NotFoundException('Card not found');
    return { ok: true as const };
  }

  /**
   * Runs `work` alone for this X account: making a card and deleting one never
   * overlap. Anything that arrives meanwhile waits for it and then decides again.
   */
  private exclusive<T>(xUserId: string, work: () => Promise<T>): Promise<T> {
    const running = this.inFlight.get(xUserId);
    if (running) {
      const retry = () => this.exclusive(xUserId, work);
      // A failure of the running work is reported to the request that started it.
      return running.then(retry, retry);
    }
    const promise = work().finally(() => this.inFlight.delete(xUserId));
    this.inFlight.set(xUserId, promise);
    return promise;
  }

  /**
   * Makes a posts card. X is read (and paid for) at most once per attempt: a final
   * no_posts or no_match answer is repeated for a day, and a read whose card failed
   * (the tagger had no answer, or storing it failed) is reused for an hour. The model
   * is asked at most TAG_ATTEMPTS_PER_READ times per read; then busy is repeated for a day.
   */
  private async build(
    client: XApiClient,
    userId: string,
    xUserId: string,
    ref: string | undefined,
  ): Promise<CreateXCardResponse> {
    const settled = this.reads.outcome(xUserId);
    if (settled) return { status: settled };
    // Checked before paying: without stocks there is nothing to tag the posts against.
    const stocks = await this.tradableStocks();
    if (!stocks.length) return { status: 'busy' };
    const read = await this.readX(client, userId, xUserId);
    if ('status' in read) return read;
    const { profile, posts } = read;
    if (!posts.length && !profile.description.trim())
      return this.settle(xUserId, 'no_posts');

    // Counted before the call, so a card that fails after the model answered (the
    // weigher or storing it) uses up an attempt too.
    const attempt = this.reads.tagAttempt(xUserId);
    if (attempt > TAG_ATTEMPTS_PER_READ) return this.settle(xUserId, 'busy');
    const tagging = await this.tagger.tag(profile.description, posts, stocks);
    if (!tagging) {
      // The read stays kept, so trying again doesn't pay X. After the last allowed
      // model call it is settled as busy for the day: the web offers interests.
      if (attempt >= TAG_ATTEMPTS_PER_READ) return this.settle(xUserId, 'busy');
      return { status: 'busy' };
    }
    const picks = rankPicks(tagging, stocks, posts.length);
    if (!picks.length) return this.settle(xUserId, 'no_match');

    const row = await this.cards.replace({
      id: randomBytes(9).toString('base64url'),
      privyUserId: userId,
      xUserId,
      xUsername: profile.username,
      xName: profile.name,
      avatarUrl: profile.avatarUrl ?? null,
      label: cleanCopy(tagging.label, LABEL_MAX) ?? null,
      picks,
      // Bounded by WEIGH_TIMEOUT_MS; any failure gives an equal split, never an error.
      basket: await this.weigher.weigh(picks, 'posts'),
      postsRead: posts.length,
      source: 'posts',
      referredBy: await this.referrer(ref, userId, xUserId),
    });
    // The card is made: the posts are no longer needed.
    this.reads.forget(xUserId);
    return { status: 'ready', card: toCard(row) };
  }

  /**
   * The profile and its original posts, from the kept read or one paid read of X. Each
   * part is kept as soon as X returns it, so a retry never pays for it again. An
   * attempt that calls X is written to `x_api_reads` with its estimated cost before
   * it starts, where it counts toward the daily posts limit and the daily spend cap.
   * Each part X returns replaces its estimate with the exact price; a part X refused
   * without billing (`unbilled`) or never asked for is taken off, and an attempt X
   * billed nothing for is handed back. A part that failed any other way (a timeout)
   * may have been billed, so its estimate stays. A posts retry after a paid profile
   * goes on that profile's row once, without a second daily slot.
   */
  private async readX(
    client: XApiClient,
    userId: string,
    xUserId: string,
  ): Promise<XRead | CreateXCardResponse> {
    const kept = this.reads.read(xUserId);
    if (kept?.posts) return { profile: kept.profile, posts: kept.posts };
    const postsWanted = this.env.X_CARD_POSTS;
    const reused = kept?.readId;
    const startNew = () =>
      this.credits.startRead(
        { privyUserId: userId, xUserId },
        kept ? 0 : 1,
        postsWanted,
        CARDS_PER_USER_PER_DAY,
      );
    let start =
      reused === undefined
        ? await startNew()
        : await this.credits.extendRead(reused, 0, postsWanted);
    // The paid profile's read is gone or from before midnight: start today's own read.
    if (
      reused !== undefined &&
      'refused' in start &&
      start.refused === 'missing'
    )
      start = await startNew();
    if ('refused' in start) return { status: 'busy' };
    const { readId } = start;
    if (kept) kept.readId = undefined;
    // Estimated on the row and not yet answered by X.
    const pending = { profiles: kept ? 0 : 1, posts: postsWanted };
    let answered = false;
    try {
      let profile = kept?.profile;
      if (!profile) {
        profile = await client.profile(xUserId);
        pending.profiles = 0;
        answered = true;
        await this.credits.record(readId, ONE_PROFILE, ONE_PROFILE);
        if (profile.protected) {
          await this.credits.release(readId, pending);
          return this.settle(xUserId, 'no_posts');
        }
        this.reads.keep(xUserId, { profile, readId });
      }
      const posts = await client.originalPosts(xUserId, postsWanted);
      pending.posts = 0;
      await this.credits.record(
        readId,
        { profiles: 0, posts: posts.length },
        { profiles: 0, posts: postsWanted },
      );
      const read = { profile, posts };
      this.reads.keep(xUserId, read);
      return read;
    } catch (error) {
      await this.settleFailedRead(readId, pending, error, {
        // Only a new row X answered nothing on can be handed back whole.
        cancellable: reused === undefined && !answered,
      });
      // X billed nothing for the retry: it may use the profile's row again.
      if (kept && reused !== undefined && unbilled(error)) kept.readId = reused;
      return this.readFailed(error, userId, xUserId);
    }
  }

  /** Corrects a failed read's estimated spend (see `readX`). Never throws. */
  private async settleFailedRead(
    readId: number,
    pending: XReadParts,
    error: unknown,
    { cancellable }: { cancellable: boolean },
  ): Promise<void> {
    if (unbilled(error)) {
      if (cancellable) await this.credits.cancelRead(readId);
      else await this.credits.release(readId, pending);
      return;
    }
    // The failed call may have been billed; only the posts, when the profile is the
    // call that failed, were never asked for.
    if (pending.profiles)
      await this.credits.release(readId, { profiles: 0, posts: pending.posts });
  }

  /** What a failed X read answers, after logging and alerting. */
  private readFailed(
    error: unknown,
    userId: string,
    xUserId: string,
  ): CreateXCardResponse {
    if (error instanceof XApiNotFoundError)
      return this.settle(xUserId, 'no_posts');
    const status =
      error instanceof XApiBusyError || error instanceof XApiAuthError
        ? error.status
        : undefined;
    this.logger.warn({
      msg: 'X card read failed',
      error: error instanceof Error ? error.name : 'unknown',
      status,
      userId,
    });
    if (error instanceof XApiAuthError)
      void this.credits.authFailed(error.status);
    if (error instanceof XApiBusyError && error.outOfCredits)
      void this.credits.exhausted();
    return error instanceof XApiBusyError
      ? { status: 'busy' }
      : { status: 'unavailable' };
  }

  /** Answers `outcome` now and for the next day without reading X. */
  private settle(xUserId: string, outcome: XReadOutcome): CreateXCardResponse {
    this.reads.settle(xUserId, outcome);
    return { status: outcome };
  }

  /**
   * The card that sent this person here, if it's real and not their own (made by
   * neither their X account nor their Oren account). It counts only with the X
   * account's first card ever (see `XCardRepository.replace`).
   */
  private async referrer(
    ref: string | undefined,
    privyUserId: string,
    xUserId: string,
  ): Promise<string | null> {
    if (!ref) return null;
    // A link to a replaced card credits the account's current card.
    const card = await this.cards.findLive(ref);
    return card && card.xUserId !== xUserId && card.privyUserId !== privyUserId
      ? card.id
      : null;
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
    // Cards made before baskets have no stored plan: they read as an equal split.
    basket: planForCard(row.picks, row.basket),
    createdAt: row.createdAt.toISOString(),
  };
}

/** A referral is only ever a card id; anything else is ignored rather than refused. */
function referral(ref: string | undefined): string | undefined {
  return ref && ID_PATTERN.test(ref) ? ref : undefined;
}
