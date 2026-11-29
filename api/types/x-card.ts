/** One stock on an X card. Mirrored in `app/types/x-card.ts`. */
export interface XCardPick {
  /** Oren asset id, for linking to the stock page. */
  assetId: string;
  ticker: string;
  name: string;
  logo?: string;
  /** What the person posts about that points here, e.g. "late-night coding sessions". */
  theme?: string;
  /** Posts (and the bio) that pointed to this stock. */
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
  postsRead: number;
  createdAt: string;
}

export type CreateXCardResponse =
  | { status: 'ready'; card: XCard }
  /** X is not linked to this Oren account. */
  | { status: 'link_x' }
  /** Today's card budget is spent, or X is out of credits. Try again later. */
  | { status: 'busy' }
  /** The account has no public original posts we can read (new, protected or empty). */
  | { status: 'no_posts' }
  /** The posts did not point to any stock Oren lists. */
  | { status: 'no_match' }
  /** Cards are switched off (no X or model key on this deployment). */
  | { status: 'unavailable' };
