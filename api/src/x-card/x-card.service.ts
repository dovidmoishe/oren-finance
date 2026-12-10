import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreateXCardResponse,
  XCard,
  XCardAction,
} from '../../types/x-card';
import type { ClientIdentity } from '../abuse/client-identity';
import { ClientLimiter } from '../abuse/client-limiter';
import { StockCatalogRepository } from '../tokens/stock-catalog.repository';
import type { XApiClient, XProfile } from './x-api.client';
import { planForCard } from './x-card.basket-plan';
import { normaliseXHandle } from './x-card.handle';
import {
  interestLabel,
  interestPicks,
  parseInterests,
} from './x-card.interests';
import { XCardReader } from './x-card.reader';
import {
  accountKey,
  handleKey,
  TAG_ATTEMPTS_PER_READ,
} from './x-card.read-memory';
import { XCardRepository, type XCardRow } from './x-card.repository';
import {
  cleanCopy,
  LABEL_MAX,
  rankPicks,
  type CatalogStock,
} from './x-card.scoring';
import { XCardTagger } from './x-card.tagger';
import { XCardWeigher } from './x-card.weigher';

/** A posts card younger than this is the handle's card as is: no X read, no charge. */
export const CARD_REFRESH_DAYS = 30;
const CARD_REFRESH_MS = CARD_REFRESH_DAYS * 24 * 60 * 60_000;
// The tagger lists every ticker twice as a strict-schema enum; OpenAI allows 1,000 enum values in all.
const CATALOG_LIMIT = 400;
export const ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;

/** Who asked for a card. Anonymous visitors are welcome; `userId` only records who made it. */
export interface XCardRequester {
  /** The verified session's Oren account, when the request carried one. */
  userId?: string;
  client: ClientIdentity;
}

/** Answers that mean X couldn't be read now: an older card is shown instead. */
const UNREAD = new Set<CreateXCardResponse['status']>([
  'busy',
  'unavailable',
  'limited',
]);

/** A made card's answer, and whether it depended on the asking client's own limit. */
interface CreateOutcome {
  response: CreateXCardResponse;
  /** The client was limited: the answer (`limited`, or an older card in its place) isn't shared. */
  limited: boolean;
}

@Injectable()
export class XCardService {
  /** One card is made at a time per typed username (see `exclusive`). */
  private readonly inFlight = new Map<string, Promise<unknown>>();
  /** Requests for a username, running or waiting: simultaneous ones share one. */
  private readonly postsInFlight = new Map<string, Promise<CreateOutcome>>();

  constructor(
    private readonly cards: XCardRepository,
    private readonly catalog: StockCatalogRepository,
    private readonly tagger: XCardTagger,
    private readonly reader: XCardReader,
    private readonly weigher: XCardWeigher,
    private readonly limiter: ClientLimiter,
  ) {}

  /**
   * The card for a typed X username. The handle's posts card, when younger than
   * CARD_REFRESH_DAYS, is returned without reading X or charging the client. Otherwise
   * X is read once and a new card replaces the old one; when X can't be read now
   * (busy, switched off, or this client is limited), an older card is returned as is.
   * Simultaneous requests for one username share one answer, except one that came from
   * the asking client being limited (`limited`, or the older card shown in its place):
   * that belongs to the client that was refused, so the others try for themselves.
   */
  async create(
    requester: XCardRequester,
    username: string,
    ref?: string,
  ): Promise<CreateXCardResponse> {
    const handle = parseHandle(username);
    const key = handle.toLowerCase();
    const shared = this.postsInFlight.get(key);
    if (shared) {
      const outcome = await shared;
      if (!outcome.limited) return outcome.response;
    }
    const promise = this.exclusive(key, () =>
      this.createAlone(requester, handle, referral(ref)),
    ).finally(() => {
      if (this.postsInFlight.get(key) === promise)
        this.postsInFlight.delete(key);
    });
    this.postsInFlight.set(key, promise);
    return (await promise).response;
  }

  /**
   * A standalone card from three picked interests, shown under the typed handle. It
   * reads nothing from X, so it is never the handle's card, never replaced and never
   * earns a referral. Free, but each one is charged to the client limiter.
   */
  async createFromInterests(
    requester: XCardRequester,
    username: string,
    picked: readonly string[],
  ): Promise<CreateXCardResponse> {
    const handle = parseHandle(username);
    const interests = parseInterests(picked);
    if (!interests) throw new BadRequestException('Pick three interests.');
    const picks = interestPicks(interests, await this.tradableStocks());
    if (!picks.length) return { status: 'no_match' };

    const charge = await this.limiter.take(
      'x-card-interests',
      requester.client,
    );
    if (!charge.ok)
      return { status: 'limited', retryAfterSeconds: charge.retryAfterSeconds };
    try {
      const row = await this.cards.insertInterests({
        id: newCardId(),
        createdBy: requester.userId ?? null,
        xUsername: handle,
        xName: handle,
        avatarUrl: null,
        label: interestLabel(interests),
        picks,
        basket: await this.weigher.weigh(picks, 'interests'),
        postsRead: 0,
      });
      return { status: 'ready', card: toCard(row) };
    } catch (error) {
      // No card was made: the client isn't charged for it.
      await this.limiter.release(charge.ticket);
      throw error;
    }
  }

  /** Counts a share-button click. Public: it only increments a counter on the card. */
  async recordAction(id: string, action: XCardAction) {
    if (!ID_PATTERN.test(id) || !(await this.cards.recordAction(id, action)))
      throw new NotFoundException('Card not found');
    return { ok: true as const };
  }

  /**
   * The card for a shared link. A link to a replaced posts card answers with the X
   * account's current card, whose `id` differs from the one asked for.
   */
  async get(id: string): Promise<XCard> {
    const row = ID_PATTERN.test(id) ? await this.cards.findLive(id) : undefined;
    if (!row) throw new NotFoundException('Card not found');
    return toCard(row);
  }

  private async createAlone(
    requester: XCardRequester,
    handle: string,
    ref: string | undefined,
  ): Promise<CreateOutcome> {
    const existing = await this.cards.findActiveByUsername(handle);
    if (existing && isFresh(existing))
      return {
        response: { status: 'ready', card: toCard(existing) },
        limited: false,
      };
    const client = this.tagger.available ? this.reader.client : null;
    const result: CreateXCardResponse = client
      ? await this.build(client, requester, handle, ref)
      : { status: 'unavailable' };
    const response: CreateXCardResponse =
      UNREAD.has(result.status) && existing
        ? { status: 'ready', card: toCard(existing) }
        : result;
    // A waiting request whose own client isn't limited may still refresh the card.
    return { response, limited: result.status === 'limited' };
  }

  /**
   * Runs `work` alone for this username: two cards for one handle are never made at
   * once. Anything that arrives meanwhile waits for it and then decides again.
   */
  private exclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
    const running = this.inFlight.get(key);
    if (running) {
      const retry = () => this.exclusive(key, work);
      // A failure of the running work is reported to the request that started it.
      return running.then(retry, retry);
    }
    const promise = work().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  /**
   * Makes a posts card. X is read (and paid for) at most once per attempt: a final
   * not_found, no_posts or no_match answer is repeated for a day, and a read whose
   * card failed (the tagger had no answer, or storing it failed) is reused for an
   * hour. The model is asked at most TAG_ATTEMPTS_PER_READ times per read; then busy
   * is repeated for a day.
   */
  private async build(
    client: XApiClient,
    requester: XCardRequester,
    handle: string,
    ref: string | undefined,
  ): Promise<CreateXCardResponse> {
    const key = handleKey(handle);
    const settled = this.reader.memory.outcome(key);
    if (settled) return { status: settled };
    // Checked before paying: without stocks there is nothing to tag the posts against.
    const stocks = await this.tradableStocks();
    if (!stocks.length) return { status: 'busy' };
    const read = await this.reader.read(client, {
      username: handle,
      userId: requester.userId,
      client: requester.client,
      afterProfile: (profile) => this.afterProfile(handle, profile),
    });
    if ('status' in read) return read;
    const { profile, posts } = read;
    const keys = [key, accountKey(profile.id)];
    if (!posts.length && !profile.description.trim())
      return this.reader.settle(keys, 'no_posts');

    // Counted before the call, so a card that fails after the model answered (the
    // weigher or storing it) uses up an attempt too.
    const attempt = this.reader.memory.tagAttempt(key);
    if (attempt > TAG_ATTEMPTS_PER_READ)
      return this.reader.settle(keys, 'busy');
    const tagging = await this.tagger.tag(profile.description, posts, stocks);
    if (!tagging) {
      // The read stays kept, so trying again doesn't pay X. After the last allowed
      // model call it is settled as busy for the day.
      if (attempt >= TAG_ATTEMPTS_PER_READ)
        return this.reader.settle(keys, 'busy');
      return { status: 'busy' };
    }
    const picks = rankPicks(tagging, stocks, posts.length);
    if (!picks.length) return this.reader.settle(keys, 'no_match');

    const row = await this.cards.replace({
      id: newCardId(),
      createdBy: requester.userId ?? null,
      xUserId: profile.id,
      xUsername: profile.username,
      xName: profile.name,
      avatarUrl: profile.avatarUrl ?? null,
      label: cleanCopy(tagging.label, LABEL_MAX) ?? null,
      picks,
      // Bounded by WEIGH_TIMEOUT_MS; any failure gives an equal split, never an error.
      basket: await this.weigher.weigh(picks, 'posts'),
      postsRead: posts.length,
      referredBy: await this.referrer(ref, profile.id, requester.userId),
    });
    // The card is made: the posts are no longer needed.
    for (const done of keys) this.reader.memory.forget(done);
    return { status: 'ready', card: toCard(row) };
  }

  /**
   * Decides from the profile alone, before any posts are paid for: an answer already
   * settled for this X account (asked for under another handle), a protected account,
   * or a fresh card the account already has under its old handle (it now shows the
   * new handle, name and picture).
   */
  private async afterProfile(
    handle: string,
    profile: XProfile,
  ): Promise<CreateXCardResponse | undefined> {
    const keys = [handleKey(handle), accountKey(profile.id)];
    const settled = this.reader.memory.outcome(accountKey(profile.id));
    if (settled) return this.reader.settle(keys, settled);
    if (profile.protected) return this.reader.settle(keys, 'no_posts');
    const card = await this.cards.findActiveByXUser(profile.id);
    if (!card || !isFresh(card)) return undefined;
    const identity = {
      xUsername: profile.username,
      xName: profile.name,
      avatarUrl: profile.avatarUrl ?? null,
    };
    const unchanged =
      card.xUsername === identity.xUsername &&
      card.xName === identity.xName &&
      card.avatarUrl === identity.avatarUrl;
    const shown = unchanged
      ? card
      : ((await this.cards.rename(profile.id, identity)) ?? card);
    return { status: 'ready', card: toCard(shown) };
  }

  /**
   * The posts card that sent this visitor here, if it's real and not for the same X
   * account (nor made by the same signed-in Oren account). It counts only with the X
   * account's first posts card ever (see `XCardRepository.replace`).
   */
  private async referrer(
    ref: string | undefined,
    xUserId: string,
    userId: string | undefined,
  ): Promise<string | null> {
    if (!ref) return null;
    // A link to a replaced card credits the account's current card.
    const card = await this.cards.findLive(ref);
    if (!card || card.source !== 'posts' || card.xUserId === xUserId)
      return null;
    if (userId && card.createdBy === userId) return null;
    return card.id;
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

/** The username in what was typed, or a 400 that says what is accepted. */
function parseHandle(input: string): string {
  const handle = normaliseXHandle(input);
  if (!handle)
    throw new BadRequestException(
      'Enter an X username (letters, numbers and _, up to 15) or an x.com profile link.',
    );
  return handle;
}

function isFresh(row: XCardRow, now = Date.now()): boolean {
  return now - row.createdAt.getTime() < CARD_REFRESH_MS;
}

function newCardId(): string {
  return randomBytes(9).toString('base64url');
}

/** A referral is only ever a card id; anything else is ignored rather than refused. */
function referral(ref: string | undefined): string | undefined {
  return ref && ID_PATTERN.test(ref) ? ref : undefined;
}
