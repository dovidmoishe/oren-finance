import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { XCardAction } from '../../types/x-card';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import {
  xCardAccounts,
  xCardOptoutAccounts,
  xCardOptouts,
  xCards,
} from '../database/schema';

export type XCardRow = typeof xCards.$inferSelect;
export type NewXCardRow = typeof xCards.$inferInsert;
/** A posts card to store: read from X, so it has the X account's id. */
export type NewPostsCard = Omit<NewXCardRow, 'source' | 'xUserId'> & {
  xUserId: string;
};
/** An interests card to store: no X account, no referral. */
export type NewInterestsCard = Omit<
  NewXCardRow,
  'source' | 'xUserId' | 'referredBy'
>;
/** What X shows for an account now: stored on its card when the handle changed. */
export interface XIdentity {
  xUsername: string;
  xName: string;
  avatarUrl: string | null;
}

/**
 * The handle or its X account opted out of cards: a card for it is never stored. Thrown inside the
 * transaction that would have stored it, so nothing is written.
 */
export class XCardOptedOutError extends Error {
  override name = 'XCardOptedOutError';
  constructor() {
    super('the X handle opted out of cards');
  }
}

/** What an opt-out removed, for forgetting kept reads. */
export interface XCardOptOutResult {
  /** Cards deleted, posts and interests. */
  cards: number;
  /** X accounts whose posts card was deleted. */
  xUserIds: string[];
}

/** The X account's active card, joined against an old card id. */
const current = alias(xCards, 'current_card');

function isUniqueViolation(error: unknown): boolean {
  const { code, cause } = error as { code?: string; cause?: { code?: string } };
  return code === '23505' || cause?.code === '23505';
}

/** Active posts cards: the handle's card, one per X account and per username. */
function activePosts() {
  return and(isNull(xCards.deletedAt), eq(xCards.source, 'posts'));
}

/** An active posts card holding `username` (any case). */
function holdsUsername(username: string) {
  return and(
    activePosts(),
    sql`lower(${xCards.xUsername}) = ${username.toLowerCase()}`,
  );
}

/**
 * A replaced card keeps only its id, creator, X account id and dates, so old links
 * resolve to the account's current card.
 */
function scrubbed() {
  return {
    deletedAt: new Date(),
    xUsername: '',
    xName: '',
    avatarUrl: null,
    label: null,
    picks: [],
    // The basket reasons describe the posts, so they go with the picks.
    basket: null,
  };
}

/** The database or an open transaction. */
type Executor = Pick<Database, 'update'>;
type Checker = Pick<Database, 'execute' | 'select'>;

/**
 * The opt-out gate, held until the transaction ends: shared by card writes, exclusive
 * for an opt-out. One gate rather than a lock per handle, because an opt-out by one
 * handle must also stop a card stored for the same X account under another handle.
 * Opt-outs are rare, so card writes almost never wait on it.
 */
async function lockGate(
  tx: Pick<Database, 'execute'>,
  mode: 'card' | 'optOut',
): Promise<void> {
  await tx.execute(
    mode === 'card'
      ? sql`select pg_advisory_xact_lock_shared(hashtextextended('x-card-optout-gate', 0))`
      : sql`select pg_advisory_xact_lock(hashtextextended('x-card-optout-gate', 0))`,
  );
}

/** Whether the username (any case) or the X account opted out, as seen by `db`. */
async function optedOut(
  db: Pick<Database, 'select'>,
  username: string,
  xUserId: string | undefined,
): Promise<boolean> {
  const [handle] = await db
    .select({ username: xCardOptouts.usernameLower })
    .from(xCardOptouts)
    .where(eq(xCardOptouts.usernameLower, username.toLowerCase()))
    .limit(1);
  if (handle) return true;
  if (xUserId === undefined) return false;
  const [account] = await db
    .select({ xUserId: xCardOptoutAccounts.xUserId })
    .from(xCardOptoutAccounts)
    .where(eq(xCardOptoutAccounts.xUserId, xUserId))
    .limit(1);
  return account !== undefined;
}

/**
 * Takes the opt-out gate for a card write, then refuses it when the username or the X
 * account opted out. An opt-out either committed first (the write sees it and throws)
 * or waits for the write to commit and then deletes its card.
 */
async function claimForCard(
  tx: Checker,
  username: string,
  xUserId?: string,
): Promise<void> {
  await lockGate(tx, 'card');
  if (await optedOut(tx, username, xUserId)) throw new XCardOptedOutError();
}

/**
 * Retires another X account's active card that still shows `username`: that account
 * renamed and someone else took the handle. Its links resolve again once the account
 * makes a new card.
 */
async function releaseUsername(
  tx: Executor,
  username: string,
  xUserId: string,
): Promise<void> {
  await tx
    .update(xCards)
    .set(scrubbed())
    .where(and(holdsUsername(username), ne(xCards.xUserId, xUserId)));
}

@Injectable()
export class XCardRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** The handle's active posts card, by username in any case. */
  async findActiveByUsername(username: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(holdsUsername(username))
      .limit(1);
    return row;
  }

  /** The X account's active posts card. */
  async findActiveByXUser(xUserId: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select()
      .from(xCards)
      .where(and(eq(xCards.xUserId, xUserId), activePosts()))
      .orderBy(desc(xCards.createdAt))
      .limit(1);
    return row;
  }

  /**
   * Replaces the X account's active posts card in one transaction. When two requests
   * race, the unique indexes keep one card and the loser reads the winner's.
   * `referredBy` is kept only on the X account's first posts card ever, so a referral
   * counts once per account however often its card is refreshed. Throws
   * `XCardOptedOutError`, storing nothing, when the username opted out.
   */
  async replace(row: NewPostsCard): Promise<XCardRow> {
    try {
      return await this.db.transaction(async (tx) => {
        await claimForCard(tx, row.xUsername, row.xUserId);
        const first = await tx
          .insert(xCardAccounts)
          .values({ xUserId: row.xUserId })
          .onConflictDoNothing()
          .returning({ xUserId: xCardAccounts.xUserId });
        const card = first.length ? row : { ...row, referredBy: null };
        // The replaced card keeps its X account id, so its shared link and referrals
        // follow the account to the new card (see `findLive`).
        await tx
          .update(xCards)
          .set(scrubbed())
          .where(and(eq(xCards.xUserId, row.xUserId), activePosts()));
        await releaseUsername(tx, row.xUsername, row.xUserId);
        const [created] = await tx
          .insert(xCards)
          .values({ ...card, source: 'posts' })
          .returning();
        return created;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.findActiveByXUser(row.xUserId);
      if (existing) return existing;
      throw error;
    }
  }

  /**
   * Shows the X account's current username, name and picture on its active posts
   * card (the handle was renamed). Returns the updated card, or undefined when the
   * account has none. Throws `XCardOptedOutError` when the new username or the account
   * opted out.
   */
  async rename(
    xUserId: string,
    identity: XIdentity,
  ): Promise<XCardRow | undefined> {
    return this.db.transaction(async (tx) => {
      await claimForCard(tx, identity.xUsername, xUserId);
      await releaseUsername(tx, identity.xUsername, xUserId);
      const [row] = await tx
        .update(xCards)
        .set(identity)
        .where(and(eq(xCards.xUserId, xUserId), activePosts()))
        .returning();
      return row;
    });
  }

  /**
   * Stores an interests card. It is never replaced and never earns a referral. Throws
   * `XCardOptedOutError` when the handle opted out.
   */
  async insertInterests(row: NewInterestsCard): Promise<XCardRow> {
    return this.db.transaction(async (tx) => {
      await claimForCard(tx, row.xUsername);
      const [created] = await tx
        .insert(xCards)
        .values({
          ...row,
          source: 'interests',
          xUserId: null,
          referredBy: null,
        })
        .returning();
      return created;
    });
  }

  /** Whether the username (any case), or the X account when given, opted out of cards. */
  isOptedOut(username: string, xUserId?: string): Promise<boolean> {
    return optedOut(this.db, username, xUserId);
  }

  /**
   * Opts the username out (again is fine) and, in the same transaction, deletes every
   * active card showing it, posts and interests, keeping only what `scrubbed` keeps,
   * plus any active card of an X account already opted out. The X accounts of deleted
   * posts cards are opted out too, so the opt-out follows them to a new handle. Holds
   * the opt-out gate (see `lockGate`), so a card being stored now is either refused or
   * deleted here.
   *
   * Not covered: a card stored as `alice` whose account has since renamed to `alice2`
   * on X, then `alice2` opted out. Only X knows that `alice2` is that account, and an
   * opt-out reads nothing from X, so the card under `alice` stays on the wall and at
   * its links. Opting out `alice` as well removes it (and records the account).
   */
  async optOut(username: string): Promise<XCardOptOutResult> {
    const lower = username.toLowerCase();
    return this.db.transaction(async (tx) => {
      await lockGate(tx, 'optOut');
      await tx
        .insert(xCardOptouts)
        .values({ usernameLower: lower })
        .onConflictDoNothing();
      const optedOutAccounts = tx
        .select({ xUserId: xCardOptoutAccounts.xUserId })
        .from(xCardOptoutAccounts);
      const deleted = await tx
        .update(xCards)
        .set(scrubbed())
        .where(
          and(
            isNull(xCards.deletedAt),
            or(
              sql`lower(${xCards.xUsername}) = ${lower}`,
              inArray(xCards.xUserId, optedOutAccounts),
            ),
          ),
        )
        .returning({ xUserId: xCards.xUserId });
      const xUserIds = [
        ...new Set(
          deleted.flatMap((row) => (row.xUserId ? [row.xUserId] : [])),
        ),
      ];
      if (xUserIds.length)
        await tx
          .insert(xCardOptoutAccounts)
          .values(xUserIds.map((xUserId) => ({ xUserId })))
          .onConflictDoNothing();
      return { cards: deleted.length, xUserIds };
    });
  }

  /**
   * The card a link shows: an interests card itself; for a posts card, the X
   * account's current card (the card itself while active, or the card that replaced
   * it). Undefined when there is none or the account opted out.
   */
  async findLive(id: string): Promise<XCardRow | undefined> {
    const [row] = await this.db
      .select({
        card: xCards,
        current,
        optedOut: xCardOptoutAccounts.xUserId,
      })
      .from(xCards)
      .leftJoin(
        current,
        and(
          eq(current.xUserId, xCards.xUserId),
          isNull(current.deletedAt),
          eq(current.source, 'posts'),
        ),
      )
      .leftJoin(
        xCardOptoutAccounts,
        eq(xCardOptoutAccounts.xUserId, xCards.xUserId),
      )
      .where(eq(xCards.id, id))
      .limit(1);
    if (!row) return undefined;
    if (row.card.source === 'interests')
      return row.card.deletedAt ? undefined : row.card;
    // An opted-out account's links show nothing, never a newer card of it.
    if (row.optedOut !== null) return undefined;
    return row.current ?? undefined;
  }

  /** Counts a share button click on an active card. Returns false for an unknown card. */
  async recordAction(id: string, action: XCardAction): Promise<boolean> {
    const column = {
      post: xCards.postClicks,
      share: xCards.shareClicks,
      download: xCards.downloads,
      copy: xCards.linkCopies,
    }[action];
    const rows = await this.db
      .update(xCards)
      .set({ [ACTION_FIELD[action]]: sql`${column} + 1` })
      .where(and(eq(xCards.id, id), isNull(xCards.deletedAt)))
      .returning({ id: xCards.id });
    return rows.length > 0;
  }
}

const ACTION_FIELD = {
  post: 'postClicks',
  share: 'shareClicks',
  download: 'downloads',
  copy: 'linkCopies',
} as const;
