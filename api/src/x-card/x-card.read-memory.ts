import { BoundedTtlMap } from '../common/bounded-ttl-map';
import type { XPost, XProfile } from './x-api.client';

/** A paid X read: the profile and the original posts it returned. */
export interface XRead {
  profile: XProfile;
  posts: XPost[];
}

/**
 * What is kept of a paid read: the profile as soon as X returns it, then the posts.
 * A posts read that fails after a paid profile retries with the kept profile.
 */
export interface XKeptRead {
  profile: XProfile;
  posts?: XPost[];
  /**
   * The `x_api_reads` row that paid for the profile. A posts read that failed is
   * retried once on it, so the retry doesn't take a second daily slot.
   */
  readId?: number;
  /** Model calls made for these posts, counted before each call. */
  tagAttempts?: number;
}

/**
 * A read that answered for the day: there is nothing to make a posts card from
 * (`no_posts`, `no_match`), or the model failed on it too often (`busy`).
 */
export type XReadOutcome = 'no_posts' | 'no_match' | 'busy';

/**
 * Model calls per kept read, whether the card then failed in the model or after it
 * (storing it); after this many the read is settled as busy.
 */
export const TAG_ATTEMPTS_PER_READ = 2;

/** A paid read is kept this long so a failed card can be retried without paying X again. */
export const READ_KEEP_MS = 60 * 60_000;
/** A final no_posts or no_match answer is repeated for this long without reading X. */
export const OUTCOME_KEEP_MS = 24 * 60 * 60_000;
/** X accounts remembered at once; the least recently used are dropped first. */
export const READ_MEMORY_CAPACITY = 5_000;

/**
 * Remembers paid X reads per X user id so a retry never pays X twice. Posts live only
 * in process memory, never in the database: they are dropped once the card is made,
 * when the card is deleted, or after an hour. The API runs as a single instance, so
 * process memory is the shared state; a restart forgets everything, which only means
 * the next card reads X again.
 */
export class XReadMemory {
  private readonly reads = new BoundedTtlMap<string, XKeptRead>(
    READ_KEEP_MS,
    READ_MEMORY_CAPACITY,
  );
  private readonly outcomes = new BoundedTtlMap<string, XReadOutcome>(
    OUTCOME_KEEP_MS,
    READ_MEMORY_CAPACITY,
  );

  /** The kept read for this X account, if it was made in the last hour. */
  read(xUserId: string, now = Date.now()): XKeptRead | undefined {
    return this.reads.get(xUserId, now);
  }

  /** The final answer for this X account, if one was given in the last day. */
  outcome(xUserId: string, now = Date.now()): XReadOutcome | undefined {
    return this.outcomes.get(xUserId, now);
  }

  keep(xUserId: string, read: XKeptRead, now = Date.now()): void {
    this.reads.set(xUserId, read, now);
  }

  /**
   * Counts a model call on the kept read, before it is made, and returns how many
   * there have been, this one included. Without a kept read it is the first. The
   * read keeps its original expiry.
   */
  tagAttempt(xUserId: string, now = Date.now()): number {
    const kept = this.reads.get(xUserId, now);
    if (!kept) return 1;
    kept.tagAttempts = (kept.tagAttempts ?? 0) + 1;
    return kept.tagAttempts;
  }

  /** Records a final answer and drops the posts, which are no longer needed. */
  settle(xUserId: string, outcome: XReadOutcome, now = Date.now()): void {
    this.reads.delete(xUserId);
    this.outcomes.set(xUserId, outcome, now);
  }

  /** Forgets everything about this X account: its card was made or deleted. */
  forget(xUserId: string): void {
    this.reads.delete(xUserId);
    this.outcomes.delete(xUserId);
  }
}
