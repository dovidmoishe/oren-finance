import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CreateXCardResponse } from '../../types/x-card';
import type { ClientIdentity } from '../abuse/client-identity';
import { ClientLimiter, type ClientLimitTicket } from '../abuse/client-limiter';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  XApiAuthError,
  XApiBusyError,
  XApiClient,
  XApiNotFoundError,
  XApiUnavailableError,
  unbilled,
  type XProfile,
} from './x-api.client';
import { XCreditMonitor, type XReadParts } from './x-card.credits';
import {
  accountKey,
  handleKey,
  XReadMemory,
  type XKeptRead,
  type XRead,
  type XReadOutcome,
} from './x-card.read-memory';

export const X_API_CLIENT = Symbol('X_API_CLIENT');

const ONE_PROFILE: XReadParts = { profiles: 1, posts: 0 };

/**
 * Busy, for an attempt that cost the visitor nothing: no limiter charge kept and
 * nothing X may have billed. The web retries only these by itself.
 */
export const FREE_BUSY = { status: 'busy', retryable: true } as const;

/** A read's profile and posts, and whether this attempt paid X for them. */
export type XReadResult = XRead & { paid: boolean };

/** One request to read an X account's posts by username. */
export interface XReadRequest {
  /** The normalised username, as typed (any case). */
  username: string;
  /** The signed-in Oren account that asked, if any (for spend records only). */
  userId?: string;
  /** Who is asking, for the client limiter. */
  client: ClientIdentity;
  /**
   * Called once with the profile X returned, before the posts are read. An answer
   * ends the read there: the posts are never asked for.
   */
  afterProfile: (profile: XProfile) => Promise<CreateXCardResponse | undefined>;
}

/** Whether X may have billed this attempt; a free attempt is refunded to the client. */
interface AttemptCost {
  billed: boolean;
}

/**
 * Reads an X account's profile and original posts, paying X at most once per
 * attempt. Every attempt that calls X is charged to the client limiter first and
 * written to `x_api_reads` with its estimated cost (for the daily spend cap); an
 * attempt X billed nothing for is handed back to both.
 */
@Injectable()
export class XCardReader {
  private readonly logger = new Logger(XCardReader.name);
  /** Paid reads and final answers, so a retry never pays X again. */
  readonly memory = new XReadMemory();

  constructor(
    private readonly credits: XCreditMonitor,
    private readonly limiter: ClientLimiter,
    @Inject(X_API_CLIENT) readonly client: XApiClient | null,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** Records a final answer for every key now and for the next day. */
  settle(keys: string[], outcome: XReadOutcome): CreateXCardResponse {
    for (const key of keys) this.memory.settle(key, outcome);
    return { status: outcome };
  }

  /**
   * The profile and its original posts: from the kept read, or one paid read of X.
   * The client limiter is charged only here, right before X is called.
   */
  async read(
    client: XApiClient,
    request: XReadRequest,
  ): Promise<XReadResult | CreateXCardResponse> {
    const kept = this.memory.read(handleKey(request.username));
    if (kept?.posts)
      return { profile: kept.profile, posts: kept.posts, paid: false };
    const charge = await this.charge(request);
    if (!charge.ok)
      return 'status' in charge
        ? FREE_BUSY
        : { status: 'limited', retryAfterSeconds: charge.retryAfterSeconds };
    const cost: AttemptCost = { billed: false };
    try {
      const result = await this.paidRead(client, request, kept, cost);
      if (!('status' in result)) return { ...result, paid: true };
      // Unbilled: the charge is handed back below, so the attempt was free.
      return result.status === 'busy' && !cost.billed ? FREE_BUSY : result;
    } finally {
      if (!cost.billed) await this.limiter.release(charge.ticket);
    }
  }

  /** Charges a paid read to the client, or why not. A limiter failure fails closed. */
  private async charge(
    request: XReadRequest,
  ): Promise<
    | { ok: true; ticket: ClientLimitTicket }
    | { ok: false; retryAfterSeconds: number }
    | { ok: false; status: 'busy' }
  > {
    try {
      return await this.limiter.take('x-card-read', request.client);
    } catch (error) {
      // Documented fallback: without the limiter's answer no paid read starts.
      this.logger.warn({
        msg: 'X card client limit check failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
      return { ok: false, status: 'busy' };
    }
  }

  /**
   * One paid attempt. Each part is kept as soon as X returns it, so a retry never pays
   * for it again. Each part X returns replaces its estimate with the exact price; a
   * part X refused without billing (`unbilled`) or never asked for is taken off, and
   * an attempt X billed nothing for is handed back. A part that failed any other way
   * (a timeout) may have been billed, so its estimate stays. A posts retry after a
   * paid profile goes on that profile's row once.
   */
  private async paidRead(
    client: XApiClient,
    request: XReadRequest,
    kept: XKeptRead | undefined,
    cost: AttemptCost,
  ): Promise<XRead | CreateXCardResponse> {
    const key = handleKey(request.username);
    const postsWanted = this.env.X_CARD_POSTS;
    const reused = kept?.readId;
    const startNew = () =>
      this.credits.startRead(
        {
          privyUserId: request.userId ?? null,
          xUsername: request.username.toLowerCase(),
        },
        kept ? 0 : 1,
        postsWanted,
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
    try {
      let profile = kept?.profile;
      if (!profile) {
        profile = await client.profileByUsername(request.username);
        pending.profiles = 0;
        cost.billed = true;
        await this.credits.record(readId, ONE_PROFILE, ONE_PROFILE);
        const answer = await request.afterProfile(profile);
        if (answer) {
          await this.credits.release(readId, pending);
          return answer;
        }
        this.memory.keep(key, { profile, readId });
      }
      const posts = await client.originalPosts(profile.id, postsWanted);
      pending.posts = 0;
      cost.billed = true;
      await this.credits.record(
        readId,
        { profiles: 0, posts: posts.length },
        { profiles: 0, posts: postsWanted },
      );
      const read = { profile, posts };
      this.memory.keep(key, read);
      return read;
    } catch (error) {
      if (!isXApiError(error)) {
        // Not from X (looking up the account's card failed): no X call was left
        // unanswered, so only what was never asked for is taken off.
        await this.credits.release(readId, pending);
        throw error;
      }
      if (!unbilled(error)) cost.billed = true;
      await this.settleFailedRead(readId, pending, error, {
        // Only a new row X answered nothing on can be handed back whole.
        cancellable: reused === undefined && !cost.billed,
      });
      // X billed nothing for the retry: it may use the profile's row again.
      if (kept && reused !== undefined && unbilled(error)) kept.readId = reused;
      return this.readFailed(error, request.username, kept?.profile);
    }
  }

  /** Corrects a failed read's estimated spend (see `paidRead`). Never throws. */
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
    username: string,
    profile: XProfile | undefined,
  ): CreateXCardResponse {
    if (error instanceof XApiNotFoundError)
      return this.settle(
        profile
          ? [handleKey(username), accountKey(profile.id)]
          : [handleKey(username)],
        'not_found',
      );
    const status =
      error instanceof XApiBusyError || error instanceof XApiAuthError
        ? error.status
        : undefined;
    this.logger.warn({
      msg: 'X card read failed',
      error: error instanceof Error ? error.name : 'unknown',
      status,
      username,
    });
    if (error instanceof XApiAuthError)
      void this.credits.authFailed(error.status);
    if (error instanceof XApiBusyError && error.outOfCredits)
      void this.credits.exhausted();
    return error instanceof XApiBusyError
      ? { status: 'busy' }
      : { status: 'unavailable' };
  }
}

function isXApiError(error: unknown): boolean {
  return (
    error instanceof XApiBusyError ||
    error instanceof XApiUnavailableError ||
    error instanceof XApiNotFoundError
  );
}
