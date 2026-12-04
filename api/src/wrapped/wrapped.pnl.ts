import type {
  WrappedKind,
  WrappedPersona,
  WrappedPlay,
  WrappedPnl,
  WrappedStock,
} from '../../types/wrapped';
import { STABLE_MINTS, WSOL_MINT, chronological } from './wrapped.trades';
import type { StockTrade } from './wrapped.stats';

const DAY_MS = 86_400_000;
/** Quantities below this are rounding dust, not a position. */
const DUST = 1e-9;
/** A position needs at least this much priced cost to be a "best call". */
export const BEST_CALL_MIN_COST_USD = 10;
/** A degen play is a position held for less than this. */
export const DEGEN_MAX_HOLD_DAYS = 7;
/** A loss smaller than this isn't worth a "worst" scene. */
export const WORST_MIN_LOSS_USD = 5;
/** Below this share of priced trades, PnL would mislead, so there is none. */
export const MIN_PNL_COVERAGE = 0.5;

/**
 * Solana tokens with deep, long-lived markets: SOL and its staked forms, the big
 * ecosystem tokens and bridged BTC/ETH. Everything else (memecoins, new launches) counts
 * as small-cap for the degen play and persona. Stablecoins are never traded assets.
 */
export const BLUE_CHIP_MINTS: ReadonlySet<string> = new Set([
  WSOL_MINT,
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', // JUP
  'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', // JTO
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', // PYTH
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', // RAY
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', // mSOL
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', // JitoSOL
  'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', // bSOL
  'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', // cbBTC
  '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', // WBTC (Wormhole)
  '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', // WETH (Wormhole)
]);

export function isBlueChip(mint: string): boolean {
  return BLUE_CHIP_MINTS.has(mint) || STABLE_MINTS.has(mint);
}

/** How a trade's dollar value is found: its stablecoin side, else its SOL side × SOL's price then. */
export type SolPriceAt = (at: number) => number | null;

export function tradeUsd(
  trade: Pick<StockTrade, 'usd' | 'sol' | 'at'>,
  solUsdAt?: SolPriceAt,
): number | null {
  if (trade.usd !== null) return trade.usd;
  if (trade.sol === null || !solUsdAt) return null;
  const price = solUsdAt(trade.at);
  return price === null ? null : trade.sol * price;
}

function groupByAsset(trades: StockTrade[]): Map<string, StockTrade[]> {
  const groups = new Map<string, StockTrade[]>();
  for (const trade of [...trades].sort(chronological)) {
    const list = groups.get(trade.stock.assetId) ?? [];
    list.push(trade);
    groups.set(trade.stock.assetId, list);
  }
  return groups;
}

/**
 * How long positions were held. Sells are matched to earlier buys first in, first out by
 * quantity; each matched slice holds from its buy to its sell. The median is weighted by
 * quantity, in days. Tokens sold without a matching buy this year (they arrived earlier
 * or by transfer) have no known start and are left out.
 */
export function holdMetrics(trades: StockTrade[]): {
  medianHoldDays: number | null;
  roundTrips: number;
} {
  const holds: Array<{ days: number; weight: number }> = [];
  let roundTrips = 0;
  for (const list of groupByAsset(trades).values()) {
    const lots: Array<{ at: number; quantity: number }> = [];
    let matched = false;
    for (const trade of list) {
      if (trade.side === 'buy') {
        if (trade.quantity > DUST)
          lots.push({ at: trade.at, quantity: trade.quantity });
        continue;
      }
      let left = trade.quantity;
      while (left > DUST && lots.length) {
        const lot = lots[0];
        const take = Math.min(lot.quantity, left);
        holds.push({ days: (trade.at - lot.at) / DAY_MS, weight: take });
        matched = true;
        lot.quantity -= take;
        left -= take;
        if (lot.quantity <= DUST) lots.shift();
      }
    }
    if (matched) roundTrips += 1;
  }
  if (!holds.length) return { medianHoldDays: null, roundTrips };
  holds.sort((a, b) => a.days - b.days);
  const total = holds.reduce((sum, hold) => sum + hold.weight, 0);
  let seen = 0;
  for (const hold of holds) {
    seen += hold.weight;
    if (seen >= total / 2)
      return { medianHoldDays: round(hold.days, 2), roundTrips };
  }
  return { medianHoldDays: round(holds[holds.length - 1].days, 2), roundTrips };
}

/**
 * Assets the wallet still holds some of from this year's buys: the ones worth a current
 * price. Walked in time order the way positions are, so selling shares bought before the
 * year can't cancel out a later buy (sell 10 old shares, buy 5: those 5 are still held).
 */
export function heldAssets(trades: StockTrade[]): string[] {
  const held = new Map<string, number>();
  for (const trade of [...trades].sort(chronological)) {
    const current = held.get(trade.stock.assetId) ?? 0;
    held.set(
      trade.stock.assetId,
      trade.side === 'buy'
        ? current + trade.quantity
        : Math.max(0, current - trade.quantity),
    );
  }
  return [...held].filter(([, quantity]) => quantity > DUST).map(([id]) => id);
}

/** One asset's year, by weighted average cost. */
export interface Position {
  stock: WrappedStock;
  firstBuyAt: number;
  lastSellAt?: number;
  open: boolean;
  /** Dollars spent on priced buys. */
  costUsd: number;
  realizedUsd: number;
  unrealizedUsd: number;
  /** False when the asset is still held but has no current price. */
  valued: boolean;
}

const SOL_STOCK: WrappedStock = {
  assetId: WSOL_MINT,
  ticker: 'SOL',
  name: 'Solana',
};

/** A trade the PnL math adds itself: the SOL side of a token bought or sold for SOL. */
type Leg = StockTrade & { leg?: true };

/**
 * The SOL side of each token trade paid in SOL, as its own SOL trade: buying BONK with
 * SOL sells that SOL, selling BONK for SOL buys it. Priced at the same dollar value as
 * the token trade, so the SOL position doesn't stay "open" on SOL already spent.
 */
function solLegs(trades: StockTrade[], solUsdAt?: SolPriceAt): Leg[] {
  const sol =
    trades.find((trade) => trade.stock.assetId === WSOL_MINT)?.stock ??
    SOL_STOCK;
  const legs: Leg[] = [];
  for (const trade of trades) {
    if (trade.stock.assetId === WSOL_MINT || trade.sol === null) continue;
    const usd = tradeUsd(trade, solUsdAt);
    if (usd === null) continue;
    legs.push({
      ...trade,
      mint: WSOL_MINT,
      stock: sol,
      side: trade.side === 'buy' ? 'sell' : 'buy',
      quantity: trade.sol,
      usd,
      txUsd: null,
      sol: null,
      leg: true,
    });
  }
  return legs;
}

/**
 * Average-cost PnL per asset. Each priced buy adds to the held quantity and its cost;
 * each sell realizes amount × (sell price − average cost) and takes out that share of the
 * cost. A sell larger than the priced quantity held realizes only the matched part: the
 * rest arrived earlier or by transfer and has no known cost. Unpriced trades change
 * nothing.
 *
 * What's still held is valued at `currentPrice` (per unit, by asset id), but never more
 * of it than the wallet holds today (`balances`, by mint): tokens sold in unpriced trades
 * or sent away aren't counted as still held, and their share of the cost drops out.
 *
 * With `solLegs` (crypto), the SOL side of token trades moves the SOL position too.
 * Money moved from one tracked position into another isn't new money, so that recycled
 * amount is returned for the year's total cost.
 */
export function positions(
  trades: StockTrade[],
  options: {
    solUsdAt?: SolPriceAt;
    currentPrice: Map<string, number>;
    /** Units held today, by mint; absent when balances couldn't be read. */
    balances?: Map<string, number>;
    solLegs?: boolean;
  },
): { positions: Position[]; priced: number; recycledUsd: number } {
  const result: Position[] = [];
  let priced = 0;
  let recycled = 0;
  const all: Leg[] = options.solLegs
    ? [...trades, ...solLegs(trades, options.solUsdAt)]
    : trades;
  for (const [assetId, list] of groupByAsset(all)) {
    // Units with a known cost, and that cost. Units moved by trades that couldn't be
    // priced are `unknown`: they shift what's held, but never add cost or profit.
    let quantity = 0;
    let unknown = 0;
    let cost = 0;
    let spent = 0;
    let realized = 0;
    let firstBuyAt: number | undefined;
    let lastSellAt: number | undefined;
    const mints = new Set<string>();
    for (const trade of list as Leg[]) {
      if (!trade.leg) mints.add(trade.mint);
      const usd = tradeUsd(trade, options.solUsdAt);
      if (!(trade.quantity > DUST)) continue;
      if (usd !== null && !trade.leg) priced += 1;
      if (trade.side === 'buy') {
        if (usd === null) {
          unknown += trade.quantity;
          continue;
        }
        quantity += trade.quantity;
        cost += usd;
        spent += usd;
        if (trade.leg) recycled += usd;
        firstBuyAt ??= trade.at;
        continue;
      }
      const total = quantity + unknown;
      if (total <= DUST) continue;
      // A sale comes out of known and unknown units in proportion; only the known part,
      // with a price, realizes profit. An unpriced sale still empties what it sold, so an
      // old position can't carry into the next round trip.
      const sold = Math.min(trade.quantity, total);
      const fromKnown = sold * (quantity / total);
      const average = quantity > DUST ? cost / quantity : 0;
      if (usd !== null && fromKnown > DUST) {
        const proceeds = usd * (fromKnown / trade.quantity);
        if (trade.leg) recycled += proceeds;
        realized += proceeds - fromKnown * average;
        lastSellAt = trade.at;
      }
      cost -= fromKnown * average;
      quantity -= fromKnown;
      unknown -= sold - fromKnown;
      if (quantity <= DUST) {
        quantity = 0;
        cost = 0;
      }
    }
    if (firstBuyAt === undefined) continue;
    if (assetId === WSOL_MINT) mints.add(WSOL_MINT);
    // Value no more than the wallet holds today; the rest left by transfer or an unpriced sale.
    let held = quantity;
    if (options.balances && quantity > DUST) {
      const balance = [...mints].reduce(
        (total, mint) => total + (options.balances!.get(mint) ?? 0),
        0,
      );
      // Today's balance covers known and unknown units alike, in their proportion.
      held = Math.min(quantity, balance * (quantity / (quantity + unknown)));
    }
    const open = held > DUST;
    const heldCost = quantity > DUST ? cost * (held / quantity) : 0;
    const price = options.currentPrice.get(assetId);
    const valued = !open || price !== undefined;
    result.push({
      stock: list[0].stock,
      firstBuyAt,
      ...(lastSellAt !== undefined ? { lastSellAt } : {}),
      open,
      costUsd: round(spent, 2),
      realizedUsd: round(realized, 2),
      unrealizedUsd:
        open && price !== undefined ? round(held * price - heldCost, 2) : 0,
      valued,
    });
  }
  return { positions: result, priced, recycledUsd: round(recycled, 2) };
}

/**
 * The year's PnL across positions; null when under half the trades could be priced.
 * `recycledUsd` (money moved between tracked positions) comes off the total cost, so
 * cost is what went in from outside.
 */
export function summarizePnl(
  all: Position[],
  priced: number,
  trades: number,
  recycledUsd = 0,
): WrappedPnl | null {
  const coverage = trades ? priced / trades : 0;
  if (coverage < MIN_PNL_COVERAGE) return null;
  const realizedUsd = round(sum(all.map((p) => p.realizedUsd)), 2);
  const unrealizedUsd = round(sum(all.map((p) => p.unrealizedUsd)), 2);
  const costUsd = round(
    Math.max(0, sum(all.map((p) => p.costUsd)) - recycledUsd),
    2,
  );
  const totalUsd = round(realizedUsd + unrealizedUsd, 2);
  return {
    method: 'average_cost',
    realizedUsd,
    unrealizedUsd,
    totalUsd,
    costUsd,
    returnPct: costUsd > 0 ? round(totalUsd / costUsd, 4) : null,
    coverage: round(coverage, 3),
  };
}

function holdDays(position: Position, now: number): number {
  const end = position.open ? now : (position.lastSellAt ?? now);
  return round(Math.max(0, end - position.firstBuyAt) / DAY_MS, 2);
}

/** A time as its calendar day, stored at noon UTC; plays carry days, never exact times. */
export type DayOf = (at: number) => string;

const utcDay: DayOf = (at) =>
  `${new Date(at).toISOString().slice(0, 10)}T12:00:00.000Z`;

function toPlay(
  play: WrappedPlay['play'],
  position: Position,
  now: number,
  dayOf: DayOf,
): WrappedPlay {
  const pnlUsd = round(position.realizedUsd + position.unrealizedUsd, 2);
  return {
    play,
    assetId: position.stock.assetId,
    ticker: position.stock.ticker,
    name: position.stock.name,
    ...(position.stock.logo ? { logo: position.stock.logo } : {}),
    boughtAt: dayOf(position.firstBuyAt),
    ...(position.lastSellAt !== undefined && !position.open
      ? { soldAt: dayOf(position.lastSellAt) }
      : {}),
    open: position.open,
    holdDays: holdDays(position, now),
    costUsd: position.costUsd,
    pnlUsd,
    returnPct: position.costUsd > 0 ? round(pnlUsd / position.costUsd, 4) : 0,
  };
}

/**
 * At most one of each play, from positions with a known outcome (closed, or open with a
 * current price):
 * - best_call: the highest return on at least $10 of cost.
 * - degen (crypto only): held under 7 days in a small-cap token, the biggest by
 *   cost × how far it moved either way.
 * - investment: the longest-held position that is up.
 * - worst: the biggest dollar loss, when it's more than $5.
 */
export function pickPlays(
  all: Position[],
  kind: WrappedKind,
  now: number,
  /** The owner's calendar day of a time; UTC days by default. */
  dayOf: DayOf = utcDay,
): WrappedPlay[] {
  const known = all
    .filter((position) => position.valued && position.costUsd > 0)
    .map((position) => ({
      position,
      play: toPlay('best_call', position, now, dayOf),
    }));
  const plays: WrappedPlay[] = [];
  const best = known
    .filter(({ play }) => play.costUsd >= BEST_CALL_MIN_COST_USD)
    .sort((a, b) => b.play.returnPct - a.play.returnPct)[0];
  if (best && best.play.returnPct > 0) plays.push(best.play);

  if (kind === 'crypto') {
    const degen = known
      .filter(
        ({ position, play }) =>
          !isBlueChip(position.stock.assetId) &&
          play.holdDays < DEGEN_MAX_HOLD_DAYS,
      )
      .sort(
        (a, b) =>
          b.play.costUsd * Math.abs(b.play.returnPct) -
          a.play.costUsd * Math.abs(a.play.returnPct),
      )[0];
    if (degen) plays.push({ ...degen.play, play: 'degen' });
  }

  const investment = known
    .filter(({ play }) => play.pnlUsd > 0)
    .sort((a, b) => b.play.holdDays - a.play.holdDays)[0];
  if (investment) plays.push({ ...investment.play, play: 'investment' });

  const worst = known
    .filter(({ play }) => play.pnlUsd < -WORST_MIN_LOSS_USD)
    .sort((a, b) => a.play.pnlUsd - b.play.pnlUsd)[0];
  if (worst) plays.push({ ...worst.play, play: 'worst' });
  return plays;
}

export interface PersonaInput {
  kind: WrappedKind;
  trades: number;
  sells: number;
  /** Distinct assets traded. */
  assets: number;
  /** Trades in the most-traded asset. */
  topAssetTrades: number;
  medianHoldDays: number | null;
  roundTrips: number;
  /** Distinct months (in the owner's time zone) with at least one buy. */
  buyMonths: number;
  /** Distinct small-cap (not blue chip) crypto tokens traded. */
  smallCaps: number;
}

/**
 * The kind of trader, from how they traded and never from how it went. Rules apply in
 * order; the first that fits wins:
 * 1. explorer: fewer than 5 trades.
 * 2. degen (crypto): 12+ small-cap tokens and a median hold of 3 days or less (or no sells).
 * 3. day_trader: median hold under a day across 3+ round trips.
 * 4. diamond_hands: sells are 10% of trades or fewer, and holds of 60+ days (or no sells).
 * 5. conviction: 60%+ of trades in one asset.
 * 6. stacker: sells are 20% of trades or fewer, with buys in 4+ different months.
 * 7. swing_trader: median hold from 1 to 45 days.
 * 8. collector: 8+ assets.
 * 9. Otherwise swing_trader when they sold anything, else collector.
 */
export function persona(input: PersonaInput): WrappedPersona {
  const hold = input.medianHoldDays;
  const sellShare = input.trades ? input.sells / input.trades : 0;
  if (input.trades < 5) return 'explorer';
  if (
    input.kind === 'crypto' &&
    input.smallCaps >= 12 &&
    (hold === null || hold <= 3)
  )
    return 'degen';
  if (hold !== null && hold < 1 && input.roundTrips >= 3) return 'day_trader';
  if (sellShare <= 0.1 && (hold === null || hold >= 60)) return 'diamond_hands';
  if (input.topAssetTrades / input.trades >= 0.6) return 'conviction';
  if (sellShare <= 0.2 && input.buyMonths >= 4) return 'stacker';
  if (hold !== null && hold >= 1 && hold <= 45) return 'swing_trader';
  if (input.assets >= 8) return 'collector';
  return input.sells > 0 ? 'swing_trader' : 'collector';
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
