/** X card wire types. Mirrored in `apps/web/types/x-card.ts`; a test keeps the two identical below this line. */
import type { BasketResponse } from './execution';

/** One stock on an X card. */
export interface XCardPick {
  /** Oren asset id, for linking to the stock page. */
  assetId: string;
  ticker: string;
  name: string;
  logo?: string;
  /** What the person posts about that points here, e.g. "late-night coding sessions". */
  theme?: string;
  /** Posts (and the bio) that pointed to this stock. 0 on an interests card. */
  posts: number;
}

/** The public card. It never carries an Oren account id. */
export interface XCard {
  id: string;
  /** Collector number: the order the card was made in, starting at 1. */
  number: number;
  username: string;
  name: string;
  avatarUrl?: string;
  label?: string;
  picks: XCardPick[];
  /**
   * "posts" when read from X: the handle's own card. "interests" when a visitor picked three
   * interests under a typed handle: not read from X, so not the handle's card.
   */
  source: XCardSource;
  postsRead: number;
  /** The basket split for this card's stocks. Missing on cards made before baskets. */
  basket?: XCardBasketPlan;
  createdAt: string;
}

export type XCardSource = 'posts' | 'interests';

/**
 * How a card's stocks split into a basket. Weights are chosen once when the card is
 * made (by the model for posts cards, equal for interests cards) and stored on it, so
 * every visitor sees the same split and no model runs when someone opens a basket.
 */
export interface XCardBasketWeight {
  assetId: string;
  /** Whole percent, 10 to 80; the weights on a card add up to 100. */
  weightPercent: number;
  /** One short line about the posts behind this weight, never about the stock's prospects. */
  reason?: string;
}

export interface XCardBasketPlan {
  /** "ai" when the model set the weights from the posts; "equal" otherwise. */
  source: 'ai' | 'equal';
  weights: XCardBasketWeight[];
}

/** `POST /api/x-card/:id/basket`. The stocks always come from the card itself. */
export interface CreateXCardBasketRequest {
  amountUsd: number;
  /** A subset of the card's stocks to keep; omitted means all of them. Weights renormalise. */
  assetIds?: string[];
}

/** A card stock left out of the basket because it can't be traded right now. */
export interface XCardBasketDropped {
  assetId: string;
  ticker: string;
  name: string;
}

/** Answer to `POST /api/x-card/:id/basket`: an unsigned basket proposal to review. */
export interface CreateXCardBasketResponse {
  /** Same shape as `POST /api/execution/basket`; prepare it with `/execution/basket/prepare`. */
  basket: BasketResponse;
  /** Card stocks that were kept but can't be traded now, so they are not in the basket. */
  dropped: XCardBasketDropped[];
}

/** The interests someone can pick when Oren can't read their posts. */
export const X_CARD_INTERESTS = [
  { id: 'ai', label: 'AI' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'coffee', label: 'Coffee' },
  { id: 'evs', label: 'Cars and EVs' },
  { id: 'music', label: 'Music' },
  { id: 'movies', label: 'Movies and TV' },
  { id: 'travel', label: 'Travel' },
  { id: 'fitness', label: 'Fitness' },
  { id: 'food', label: 'Food' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'space', label: 'Space' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'gadgets', label: 'Phones and gadgets' },
  { id: 'sports', label: 'Sports' },
  { id: 'social', label: 'Social media' },
  { id: 'chips', label: 'Chips and hardware' },
] as const;

export type XCardInterest = (typeof X_CARD_INTERESTS)[number]['id'];

/** Card button clicks counted on the card (no visitor data). */
export const X_CARD_ACTIONS = ['post', 'share', 'download', 'copy'] as const;

export type XCardAction = (typeof X_CARD_ACTIONS)[number];

/** X usernames: what X allows, after the server strips `@` or an x.com link. */
export const X_USERNAME_PATTERN = /^[A-Za-z0-9_]{1,15}$/;

/**
 * First path segments of x.com links that are X's own pages, not accounts, so
 * `x.com/home` is never read (and paid for) as @home. Intent links name the account in
 * `screen_name` instead. Lowercase.
 */
export const X_RESERVED_PATHS: readonly string[] = [
  'home',
  'i',
  'search',
  'explore',
  'intent',
  'settings',
  'messages',
  'notifications',
  'compose',
  'hashtag',
  'share',
  'login',
  'logout',
  'signup',
  'tos',
  'privacy',
  'about',
  'jobs',
  'account',
  'lists',
  'bookmarks',
  'communities',
  'download',
  'following',
];

/** `POST /api/x-card`. Anyone can make the card of any public X account; no sign-in. */
export interface CreateXCardRequest {
  /** An X username, `@username`, or an x.com / twitter.com profile link. */
  username: string;
  /** The card whose link brought this visitor here. */
  ref?: string;
}

/** `POST /api/x-card/interests`: a standalone card from three interests, shown under the typed handle. */
export interface CreateInterestsCardRequest extends CreateXCardRequest {
  interests: XCardInterest[];
}

export type CreateXCardResponse =
  | { status: 'ready'; card: XCard }
  /**
   * X can't be read right now (out of credits or rate limited). Offer the interests card.
   * `retryable` means this attempt cost the visitor nothing (no limiter charge kept, X not
   * billed), so the web may try again by itself; without it, never retry automatically.
   */
  | { status: 'busy'; retryable?: true }
  /** The account has no public original posts we can read (new, protected or empty). */
  | { status: 'no_posts' }
  /** The posts did not point to any stock Oren lists. */
  | { status: 'no_match' }
  /** X has no account with this username (or it is suspended). */
  | { status: 'not_found' }
  /** The account opted out of cards: nothing is read or made for it. */
  | { status: 'opted_out' }
  /** This device or network made too many new cards; try again after `retryAfterSeconds`. */
  | { status: 'limited'; retryAfterSeconds: number }
  /** Cards are switched off (no X or model key on this deployment). */
  | { status: 'unavailable' };

/**
 * `GET /api/x-card/wall?before=<cursor>`: posts cards on the public wall, newest first.
 * Interests cards never appear (anyone can make one under any handle).
 */
export interface XCardWallResponse {
  /** Posts cards on the wall in all. */
  total: number;
  cards: XCard[];
  /** Pass as `before` for the next page; absent on the last page. */
  next?: string;
}

/**
 * `POST /api/x-card/opt-out`, answered `{ ok: true }`. Anyone may opt a handle out, as
 * it only removes: its cards are deleted, it leaves the wall and it is never read again.
 */
export interface XCardOptOutRequest {
  /** An X username, `@username`, or an x.com profile link. */
  username: string;
}
