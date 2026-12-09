/** Oren Wrapped: a wallet's year in tokenized stocks or crypto. Mirrors `api/types/wrapped.ts`. */

export type WrappedSide = 'buy' | 'sell';

/** Which trades a Wrapped tells the story of. One scan finds both; the owner picks. */
export type WrappedKind = 'stocks' | 'crypto';

/** A tokenized stock, or a crypto token (then `assetId` is its mint). */
export interface WrappedStock {
  assetId: string;
  ticker: string;
  name: string;
  logo?: string;
}

export interface WrappedStockTrades extends WrappedStock {
  trades: number;
}

export interface WrappedMoment extends WrappedStock {
  side: WrappedSide;
  /** The day of the trade in the owner's time zone, as noon UTC (public cards carry no exact time). */
  at: string;
}

export interface WrappedHolding extends WrappedStock {
  /** Share of the wallet's tokenized-stock value today, 0 to 1. */
  share: number;
}

/**
 * The kind of trader someone was, from how they traded: how long they held, how often
 * they went in and out, how concentrated or spread out they were. Never from outcomes.
 */
export type WrappedPersona =
  /** Bought and held: few sells, long holds. */
  | 'diamond_hands'
  /** In and out within a day, again and again. */
  | 'day_trader'
  /** Held for days to weeks, then moved on. */
  | 'swing_trader'
  /** Most of their volume in one asset. */
  | 'conviction'
  /** Crypto only: many small-cap tokens, short holds. */
  | 'degen'
  /** Spread across many assets, none dominant. */
  | 'collector'
  /** Mostly buys, in steady amounts, month after month. */
  | 'stacker'
  /** Not enough trades to call it yet. */
  | 'explorer';

/**
 * Public stats: safe to show on a shared card. Counts and shares only, never dollar
 * amounts, prices, profit or returns.
 */
export interface WrappedStats {
  kind: WrappedKind;
  year: number;
  trades: number;
  buys: number;
  sells: number;
  /** Distinct stocks (or crypto tokens) traded. */
  stocks: number;
  /** Distinct days with a trade, in the owner's time zone. */
  activeDays: number;
  /** Up to three, most trades first. */
  topStocks: WrappedStockTrades[];
  firstTrade?: WrappedMoment;
  /** Largest trade by dollar value. The amount itself stays private. */
  biggestTrade?: WrappedMoment;
  /** 1 to 12, in the owner's time zone. */
  busiestMonth?: { month: number; trades: number };
  /** Share of trades on Saturday or Sunday, 0 to 1. */
  weekendShare: number;
  /** Share of trades between 00:00 and 05:59, 0 to 1. */
  nightShare: number;
  /** Trades in each month, January first, in the owner's time zone. Absent on older cards. */
  monthly?: number[];
  /** Trades in each hour of the day, midnight first, in the owner's time zone. Absent on older cards. */
  hourly?: number[];
  /** Trades on each day of the week, Monday first, in the owner's time zone. Absent on older cards. */
  weekly?: number[];
  /** Up to three current holdings by value. Tokenized stocks only; empty for crypto. */
  holdings: WrappedHolding[];
  persona: WrappedPersona;
  /**
   * A playful, personalised name for `persona` written by Oren's model from the public
   * facts above (2 to 4 words, at most 28 characters). Absent when the model wasn't used.
   */
  personaTitle?: string;
  /** One sentence on how they traded, written the same way (at most 110 characters). */
  personaLine?: string;
  /** Median days a position was held before it was sold, from matched buys and sells; null with no sells. */
  medianHoldDays: number | null;
  /** Assets bought and later sold at least once. */
  roundTrips: number;
  /**
   * Network fees the wallet paid this year (base plus priority fee), on every transaction
   * it paid for, failed ones included. The same for both views. Absent on older cards.
   */
  fees?: WrappedFees;
  /** True when the scan stopped at its transaction cap, so counts are a floor. */
  partial: boolean;
}

export interface WrappedFees {
  sol: number;
  /** Transactions the wallet paid the fee on. */
  transactions: number;
  /** Of those, how many failed (the fee is charged anyway). */
  failed: number;
}

/**
 * Where this Wrapped sits among everyone's, worked out when it's read. Percentages are
 * "top X%": 3 means this wallet made more trades than 97% of Wrapped of the same kind.
 */
export interface WrappedRanks {
  /** Top X% by number of trades; null until there are enough Wrapped to compare. */
  tradesTopPct: number | null;
  /** Top X% among Wrapped whose number one is the same asset, by trades in it. */
  topAssetTopPct: number | null;
  /** How many Wrapped share that number one, including this one. */
  topAssetFans: number;
}

/**
 * Profit and loss by weighted average cost, the method most wallet trackers use: each
 * buy updates the asset's average cost; each sell realizes (sell price − average cost) ×
 * amount; what's still held is valued at today's price. Trades with no dollar value
 * (no stablecoin or SOL side we can price) are left out, and `coverage` says how many.
 */
export interface WrappedPnl {
  method: 'average_cost';
  realizedUsd: number;
  unrealizedUsd: number;
  totalUsd: number;
  /** Dollars spent on priced buys this year. */
  costUsd: number;
  /** totalUsd ÷ costUsd; null when nothing was priced. */
  returnPct: number | null;
  /** Share of trades with a dollar value, 0 to 1. */
  coverage: number;
}

/** One position worth telling: the asset, when it was bought (and sold), and how it went. */
export interface WrappedPlay extends WrappedStock {
  /**
   * best_call: highest return on a position of at least $10.
   * degen: the boldest short hold, by size × how far it moved, in a small-cap or new token.
   * investment: the longest-held position still up.
   * worst: the biggest loss, for the honest ones.
   */
  play: 'best_call' | 'degen' | 'investment' | 'worst';
  boughtAt: string;
  /** Last sell, when the position was closed. */
  soldAt?: string;
  open: boolean;
  holdDays: number;
  costUsd: number;
  pnlUsd: number;
  returnPct: number;
}

/**
 * Dollar figures. Always shown to the signed-in owner; on the public card only when the
 * owner turns on "Share amounts".
 */
export interface WrappedPrivateStats {
  /** Sum of the USDC side of stock trades; null when no trade had a USDC side. */
  volumeUsd: number | null;
  biggestTradeUsd: number | null;
  /** Null when too few trades could be priced (coverage under 50%). */
  pnl?: WrappedPnl | null;
  /** Up to one of each play. */
  plays?: WrappedPlay[];
  /** The network fees in dollars, each priced at SOL's price that day; null when SOL history was unavailable. */
  feesUsd?: number | null;
}

/** The public Wrapped card. Never carries the Oren account id or the full wallet. */
export interface Wrapped {
  id: string;
  /** Collector number, in the order Wrapped cards were made. */
  number: number;
  /** "7xKX…9fQa" */
  walletShort: string;
  /** From a linked X account, when there is one. */
  name?: string;
  username?: string;
  avatarUrl?: string;
  stats: WrappedStats;
  /** Present only when the owner chose to share amounts. */
  amounts?: WrappedPrivateStats;
  ranks?: WrappedRanks;
  createdAt: string;
}

/** What the owner can choose between: trade and asset counts per kind, null when none. */
export type WrappedChoices = Record<WrappedKind, { trades: number; assets: number } | null>;

export type WrappedStatusResponse =
  | { status: 'none' }
  /** The scan is running: `scanned` of up to `total` transactions read so far. */
  | { status: 'building'; scanned: number; total: number | null }
  /** `wrapped` is the kind the owner last chose (stocks first when both exist). */
  | { status: 'ready'; wrapped: Wrapped; private: WrappedPrivateStats; shareAmounts: boolean; choices: WrappedChoices }
  /** The wallet has no stock or crypto trades this year. */
  | { status: 'empty'; year: number }
  | { status: 'failed' };

/**
 * A Wrapped picked to show on the Wrapped page. `section` groups them ("featured" for the
 * main row; later ones such as "loyal" or "night_owls"), `title` is an optional headline.
 */
export interface WrappedFeature {
  section: string;
  title?: string;
  wrapped: Wrapped;
}

export interface WrappedFeaturedResponse {
  year: number;
  features: WrappedFeature[];
}

/**
 * On-chain Wrapped for a pasted address. Counts and shares only: no dollar amounts,
 * no linked X profile, and no Oren account id. Mirrors `api/types/wrapped.ts`.
 * The app image does not contain `api/`, so this copy stays in the web package.
 */
export interface WrappedAddressCard {
  walletShort: string;
  stats: WrappedStats;
  ranks?: WrappedRanks;
  createdAt: string;
  /**
   * Set only when this lookup created the card and the card has no X identity and no
   * shared amounts, so `/wrapped/:shareId` and its images stay public-safe.
   */
  shareId?: string;
  /** Collector number. Present together with `shareId`. */
  number?: number;
}

export type WrappedAddressResponse =
  | { status: 'building'; token: string; scanned: number; total: number | null }
  | { status: 'ready'; token: string; wrapped: WrappedAddressCard; choices: WrappedChoices }
  | { status: 'empty'; token: string; year: number }
  | { status: 'failed'; token: string };
