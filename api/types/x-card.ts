/** One stock on an X card. Mirrored in `app/types/x-card.ts`. */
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

/** The public card. It never carries the Oren account id. */
export interface XCard {
  id: string;
  /** Collector number: the order the card was made in, starting at 1. */
  number: number;
  username: string;
  name: string;
  avatarUrl?: string;
  label?: string;
  picks: XCardPick[];
  /** "posts" when read from X; "interests" when the person picked three interests. */
  source: XCardSource;
  postsRead: number;
  createdAt: string;
}

export type XCardSource = 'posts' | 'interests';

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
export type XCardAction = 'post' | 'share' | 'download' | 'copy';

export type CreateXCardResponse =
  | { status: 'ready'; card: XCard }
  /** X is not linked to this Oren account. */
  | { status: 'link_x' }
  /** X can't be read right now (out of credits or rate limited). Offer the interests card. */
  | { status: 'busy' }
  /** The account has no public original posts we can read (new, protected or empty). */
  | { status: 'no_posts' }
  /** The posts did not point to any stock Oren lists. */
  | { status: 'no_match' }
  /** Cards are switched off (no X or model key on this deployment). */
  | { status: 'unavailable' };
