import type {
  WrappedHolding,
  WrappedKind,
  WrappedMoment,
  WrappedPrivateStats,
  WrappedStats,
  WrappedStock,
  WrappedStockTrades,
} from '../../types/wrapped';
import type { Position } from '../../types/position';
import type { ClassifiedTrade } from './wrapped.trades';
import {
  holdMetrics,
  isBlueChip,
  persona,
  pickPlays,
  positions,
  summarizePnl,
  type SolPriceAt,
} from './wrapped.pnl';

/** A classified trade with the stock (or crypto token) it resolved to. */
export interface StockTrade extends ClassifiedTrade {
  stock: WrappedStock;
}

/** The IANA zone if this runtime knows it, else UTC. */
export function safeTimeZone(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 64)
    return 'UTC';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: value.trim(),
    }).resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

/** The calendar year at `at` in the time zone. */
export function localYear(at: number, timeZone: string): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(
      new Date(at),
    ),
  );
}

/** How far the zone's wall clock is ahead of UTC at `at`, in ms. */
function zoneOffset(at: number, timeZone: string): number {
  const parts: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at)))
    parts[part.type] = part.value;
  const wall = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  );
  return wall - Math.floor(at / 1000) * 1000;
}

/** Midnight on Jan 1 of `year` in the time zone, as ms since epoch. */
export function yearStart(year: number, timeZone: string): number {
  const midnightUtc = Date.UTC(year, 0, 1);
  const first = midnightUtc - zoneOffset(midnightUtc, timeZone);
  // Again at the found instant, in case the offset differs there.
  return midnightUtc - zoneOffset(first, timeZone);
}

interface LocalTime {
  day: string;
  month: number;
  hour: number;
  /** 0 for Monday through 6 for Sunday. */
  weekday: number;
  weekend: boolean;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function localClock(timeZone: string): (at: number) => LocalTime {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  return (at) => {
    const parts: Record<string, string> = {};
    for (const part of format.formatToParts(new Date(at)))
      parts[part.type] = part.value;
    return {
      day: `${parts.year}-${parts.month}-${parts.day}`,
      month: Number(parts.month),
      hour: Number(parts.hour) % 24,
      weekday: WEEKDAYS.indexOf(parts.weekday),
      weekend: parts.weekday === 'Sat' || parts.weekday === 'Sun',
    };
  };
}

function share(part: number, whole: number): number {
  return whole ? Math.round((part / whole) * 1000) / 1000 : 0;
}

function stockOf(stock: WrappedStock): WrappedStock {
  return {
    assetId: stock.assetId,
    ticker: stock.ticker,
    name: stock.name,
    ...(stock.logo ? { logo: stock.logo } : {}),
  };
}

/**
 * A public moment carries the day only, never the exact time: with the ticker, side and a
 * to-the-second time, anyone could find the trade on chain and, with the short wallet,
 * the whole address. The owner's local calendar day is stored at noon UTC, so it reads
 * as the same day wherever it's shown.
 */
function moment(
  trade: StockTrade,
  clock: (at: number) => LocalTime,
): WrappedMoment {
  return {
    ...stockOf(trade.stock),
    side: trade.side,
    at: `${clock(trade.at).day}T12:00:00.000Z`,
  };
}

/** Oldest first; same block time falls back to signature, then mint, so order is stable. */
function chronological(a: StockTrade, b: StockTrade): number {
  return (
    a.at - b.at ||
    a.signature.localeCompare(b.signature) ||
    a.mint.localeCompare(b.mint)
  );
}

/** Up to three current tokenized-stock holdings by value, as shares of their total. */
export function topHoldings(positions: Position[]): WrappedHolding[] {
  const held = positions.filter(
    (position) => Number.isFinite(position.valueUsd) && position.valueUsd > 0,
  );
  const total = held.reduce((sum, position) => sum + position.valueUsd, 0);
  return held
    .sort((a, b) => b.valueUsd - a.valueUsd || a.ticker.localeCompare(b.ticker))
    .slice(0, 3)
    .map((position) => ({
      ...stockOf(position),
      share: share(position.valueUsd, total),
    }));
}

/**
 * The year's stats from classified trades. Deterministic: the same trades, holdings and
 * time zone always give the same card. Public stats carry counts and shares only.
 */
export function computeStats(
  trades: StockTrade[],
  options: {
    kind: WrappedKind;
    year: number;
    timeZone: string;
    holdings: WrappedHolding[];
    partial: boolean;
    /** SOL's USD price at a time, for trades paid in SOL; absent means they're unpriced. */
    solUsdAt?: SolPriceAt;
    /** Today's price per unit, by asset id, for what's still held. */
    currentPrice?: Map<string, number>;
    /** Units the wallet holds today, by mint; caps what counts as still held. */
    balances?: Map<string, number>;
    /** For tests: the time open positions are measured to. */
    now?: number;
  },
): { stats: WrappedStats; private: WrappedPrivateStats } {
  const sorted = [...trades].sort(chronological);
  const clock = localClock(safeTimeZone(options.timeZone));
  const days = new Set<string>();
  const months = new Map<number, number>();
  const byStock = new Map<string, WrappedStockTrades & { last: number }>();
  const buyMonths = new Set<number>();
  const monthly = Array.from({ length: 12 }, () => 0);
  const hourly = Array.from({ length: 24 }, () => 0);
  const weekly = Array.from({ length: 7 }, () => 0);
  let weekend = 0;
  let night = 0;

  for (const trade of sorted) {
    const local = clock(trade.at);
    days.add(local.day);
    if (trade.side === 'buy') buyMonths.add(local.month);
    months.set(local.month, (months.get(local.month) ?? 0) + 1);
    if (local.weekend) weekend += 1;
    if (local.hour < 6) night += 1;
    monthly[local.month - 1] += 1;
    hourly[local.hour] += 1;
    if (local.weekday >= 0) weekly[local.weekday] += 1;
    const entry = byStock.get(trade.stock.assetId) ?? {
      ...stockOf(trade.stock),
      trades: 0,
      last: 0,
    };
    entry.trades += 1;
    entry.last = Math.max(entry.last, trade.at);
    byStock.set(trade.stock.assetId, entry);
  }

  const topStocks = [...byStock.values()]
    .sort(
      (a, b) =>
        b.trades - a.trades ||
        b.last - a.last ||
        a.ticker.localeCompare(b.ticker),
    )
    .slice(0, 3)
    .map(({ last, ...stock }) => (void last, stock));

  let busiestMonth: WrappedStats['busiestMonth'];
  for (const [month, count] of [...months].sort((a, b) => a[0] - b[0])) {
    // Ties go to the later month.
    if (!busiestMonth || count >= busiestMonth.trades)
      busiestMonth = { month, trades: count };
  }

  let biggest: StockTrade | undefined;
  for (const trade of sorted) {
    if (trade.usd === null) continue;
    if (!biggest || trade.usd > biggest.usd!) biggest = trade;
  }

  const volume = new Map<string, number>();
  for (const trade of sorted)
    if (trade.txUsd !== null) volume.set(trade.signature, trade.txUsd);
  const volumeUsd = volume.size
    ? Math.round([...volume.values()].reduce((a, b) => a + b, 0) * 100) / 100
    : null;

  const buys = sorted.filter((trade) => trade.side === 'buy').length;
  const counts = {
    trades: sorted.length,
    buys,
    sells: sorted.length - buys,
    stocks: byStock.size,
    topStocks,
    weekendShare: share(weekend, sorted.length),
    nightShare: share(night, sorted.length),
    monthly,
    hourly,
    weekly,
  };
  const holds = holdMetrics(sorted);
  const now = options.now ?? Date.now();
  const valued = positions(sorted, {
    solUsdAt: options.solUsdAt,
    currentPrice: options.currentPrice ?? new Map<string, number>(),
    ...(options.balances ? { balances: options.balances } : {}),
    solLegs: options.kind === 'crypto',
  });
  const pnl = summarizePnl(
    valued.positions,
    valued.priced,
    sorted.length,
    valued.recycledUsd,
  );
  return {
    stats: {
      kind: options.kind,
      year: options.year,
      ...counts,
      activeDays: days.size,
      ...(sorted[0] ? { firstTrade: moment(sorted[0], clock) } : {}),
      ...(biggest ? { biggestTrade: moment(biggest, clock) } : {}),
      ...(busiestMonth ? { busiestMonth } : {}),
      holdings: options.kind === 'stocks' ? options.holdings : [],
      persona: persona({
        kind: options.kind,
        trades: counts.trades,
        sells: counts.sells,
        assets: counts.stocks,
        topAssetTrades: topStocks[0]?.trades ?? 0,
        medianHoldDays: holds.medianHoldDays,
        roundTrips: holds.roundTrips,
        buyMonths: buyMonths.size,
        smallCaps:
          options.kind === 'crypto'
            ? [...byStock.keys()].filter((id) => !isBlueChip(id)).length
            : 0,
      }),
      medianHoldDays: holds.medianHoldDays,
      roundTrips: holds.roundTrips,
      partial: options.partial,
    },
    private: {
      volumeUsd,
      biggestTradeUsd: biggest?.usd ?? null,
      pnl,
      plays: pnl
        ? pickPlays(
            valued.positions,
            options.kind,
            now,
            (at) => `${clock(at).day}T12:00:00.000Z`,
          )
        : [],
    },
  };
}
