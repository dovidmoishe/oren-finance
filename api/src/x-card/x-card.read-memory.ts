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
 * A read that answered for the day: X has no such account (`not_found`), there is
 * nothing to make a posts card from (`no_posts`, `no_match`), or the model failed on
 * it too often (`busy`).
 */
export type XReadOutcome = 'not_found' | 'no_posts' | 'no_match' | 'busy';

/** The memory key for a typed username, before X says which account it is. */
export function handleKey(username: string): string {
  return `handle:${username.toLowerCase()}`;
}

/** The memory key for an X account, once X answered with its id. */
export function accountKey(xUserId: string): string {
  return `account:${xUserId}`;
}

/**
 * Model calls per kept read, whether the card then failed in the model or after it
 * (storing it); after this many the read is settled as busy.
 */
export const TAG_ATTEMPTS_PER_READ = 2;

/** A paid read is kept this long so a failed card can be retried without paying X again. */
export const READ_KEEP_MS = 60 * 60_000;
/** A final not_found, no_posts or no_match answer is repeated for this long without reading X. */
export const OUTCOME_KEEP_MS = 24 * 60 * 60_000;
/** Keys remembered at once; the least recently used are dropped first. */
export const READ_MEMORY_CAPACITY = 5_000;

/**
 * Remembers paid X reads so a retry never pays X twice. Keys are a typed username
 * (`handleKey`) before X answers and the X account (`accountKey`) after, so a renamed
 * handle finds its account's answer. Posts live only in process memory, never in the
 * database: they are dropped once the card is made, or after an hour. The API runs as a single instance, so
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

  /** The kept read for this key, if it was made in the last hour. */
  read(key: string, now = Date.now()): XKeptRead | undefined {
    return this.reads.get(key, now);
  }

  /** The final answer for this key, if one was given in the last day. */
  outcome(key: string, now = Date.now()): XReadOutcome | undefined {
    return this.outcomes.get(key, now);
  }

  keep(key: string, read: XKeptRead, now = Date.now()): void {
    this.reads.set(key, read, now);
  }

  /**
   * Counts a model call on the kept read, before it is made, and returns how many
   * there have been, this one included. Without a kept read it is the first. The
   * read keeps its original expiry.
   */
  tagAttempt(key: string, now = Date.now()): number {
    const kept = this.reads.get(key, now);
    if (!kept) return 1;
    kept.tagAttempts = (kept.tagAttempts ?? 0) + 1;
    return kept.tagAttempts;
  }

  /** Records a final answer and drops the posts, which are no longer needed. */
  settle(key: string, outcome: XReadOutcome, now = Date.now()): void {
    this.reads.delete(key);
    this.outcomes.set(key, outcome, now);
  }

  /** Forgets everything under this key: its card was made. */
  forget(key: string): void {
    this.reads.delete(key);
    this.outcomes.delete(key);
  }
}
