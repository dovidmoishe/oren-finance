/**
 * The deterministic holder read for a stock's Solana token: computed here
 * from stored daily counts, never by a model. The agent only explains it.
 */

const DAY = 86_400_000;
/** CoinGecko's holder data older than this is stale. */
export const STALE_AFTER_MS = 48 * 3_600_000;

/** One stored day: the shape `HoldersRepository.history` returns. */
export interface HolderDay {
  /** UTC day, `YYYY-MM-DD`. */
  day: string;
  source: 'token_info' | 'holders_chart';
  holderCount: number;
  top10Pct: number | null;
  rank11to20Pct: number | null;
  rank21to40Pct: number | null;
  restPct: number | null;
  sourceUpdatedAt: Date | null;
}

export interface HolderDistribution {
  top10Pct: number;
  rank11to20Pct: number;
  rank21to40Pct: number;
  restPct: number;
}

export type HolderDataQuality = 'ok' | 'partial' | 'stale';

export interface HolderRead {
  holderCount: number;
  /** % change against the count about 7 and 30 days earlier; null without one. */
  holderGrowth7dPct: number | null;
  holderGrowth30dPct: number | null;
  /** Share of total supply by holder rank, from the latest Token Info. */
  distribution: HolderDistribution | null;
  /** The UTC day of the latest count. */
  asOfDay: string;
  sourceUpdatedAt: string | null;
  dataQuality: HolderDataQuality;
}

/** How far a baseline day may sit before its target, so a missed day still counts. */
const BASELINE_SLACK_DAYS = { 7: 3, 30: 5 } as const;

export function utcDay(at: number | Date): string {
  return new Date(at).toISOString().slice(0, 10);
}

function dayMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** % growth from the latest count to the one `days` before it, or null. */
function growth(
  days: HolderDay[],
  latest: HolderDay,
  span: 7 | 30,
): number | null {
  const target = dayMs(latest.day) - span * DAY;
  const earliest = target - BASELINE_SLACK_DAYS[span] * DAY;
  let base: HolderDay | undefined;
  for (const d of days) {
    const at = dayMs(d.day);
    if (at <= target && at >= earliest && (!base || at > dayMs(base.day)))
      base = d;
  }
  if (!base || base.holderCount <= 0) return null;
  return round2((latest.holderCount / base.holderCount - 1) * 100);
}

function distributionOf(day: HolderDay): HolderDistribution | null {
  const { top10Pct, rank11to20Pct, rank21to40Pct, restPct } = day;
  if (
    top10Pct === null ||
    rank11to20Pct === null ||
    rank21to40Pct === null ||
    restPct === null
  )
    return null;
  return {
    top10Pct: round2(top10Pct),
    rank11to20Pct: round2(rank11to20Pct),
    rank21to40Pct: round2(rank21to40Pct),
    restPct: round2(restPct),
  };
}

/** The read from stored days, or null when there are none. */
export function holderRead(
  days: HolderDay[],
  now = Date.now(),
): HolderRead | null {
  if (!days.length) return null;
  const latest = days.reduce((a, b) => (dayMs(b.day) > dayMs(a.day) ? b : a));
  const latestInfo = days
    .filter((d) => d.source === 'token_info')
    .reduce<HolderDay | null>(
      (a, b) => (!a || dayMs(b.day) > dayMs(a.day) ? b : a),
      null,
    );
  const g7 = growth(days, latest, 7);
  const g30 = growth(days, latest, 30);
  const updatedAt = latest.sourceUpdatedAt?.getTime() ?? dayMs(latest.day);
  const dataQuality: HolderDataQuality =
    now - updatedAt > STALE_AFTER_MS
      ? 'stale'
      : g7 === null || g30 === null || !latestInfo
        ? 'partial'
        : 'ok';
  return {
    holderCount: latest.holderCount,
    holderGrowth7dPct: g7,
    holderGrowth30dPct: g30,
    distribution: latestInfo ? distributionOf(latestInfo) : null,
    asOfDay: latest.day,
    sourceUpdatedAt: latest.sourceUpdatedAt?.toISOString() ?? null,
    dataQuality,
  };
}
