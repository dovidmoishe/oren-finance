import type { SessionClose } from '../coingecko/coingecko.client';
import { toUsd } from './paper-trades';
import type {
  WhatIfKind,
  WhatIfOutcome,
  WhatIfStatus,
} from '../../types/strategy-what-if';

/**
 * Hindsight for a paper agent: how each trade and skipped order compares
 * with doing the opposite, at the daily close 5, 20 and 60 sessions later.
 * A buy is measured against not buying, a sale against holding on, a skipped
 * buy against buying and a skipped sale against selling. Prices are daily
 * closes and leave out trading costs, so this is a guide to the rules, not a
 * second ledger. Pure: the job reads closes and stores the result.
 */

export const WHAT_IF_HORIZONS = [5, 20, 60] as const;
/** The horizon the summary compares on: about a month. */
export const SUMMARY_HORIZON = 20;
/** Past this, an event whose closes never all arrived stops waiting. 60 sessions is about 87 days. */
export const WHAT_IF_EXPIRE_DAYS = 120;
/** Sessions of closes the job reads to cover an event and its longest horizon. */
export const WHAT_IF_SESSIONS = 100;

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const cents = (v: number) => Math.round(v * 100) / 100;

export interface WhatIfEvent {
  kind: WhatIfKind;
  side: 'buy' | 'sell';
  /** The order's size in USD. */
  usd: number;
  at: Date;
}

export interface WhatIfResult {
  baseSession: string | null;
  baseClose: number | null;
  outcomes: WhatIfOutcome[];
  status: WhatIfStatus;
}

/** +1 when what happened gains as the price rises: a buy, or a skipped sale. */
const direction = (e: Pick<WhatIfEvent, 'kind' | 'side'>) =>
  (e.kind === 'fill') === (e.side === 'buy') ? 1 : -1;

/**
 * Measures one event against `closes` (oldest first, one per session). The
 * base is the last session that closed before the event: the close the
 * agent decided on.
 */
export function evaluateWhatIf(
  event: WhatIfEvent,
  closes: SessionClose[],
  now: Date,
): WhatIfResult {
  const expired = +now - +event.at > WHAT_IF_EXPIRE_DAYS * DAY;
  const baseAt = closes.findLastIndex((c) => c.session + DAY <= +event.at);
  const base = baseAt >= 0 ? closes[baseAt] : null;
  if (!base || !(base.close > 0))
    return {
      baseSession: null,
      baseClose: null,
      outcomes: [],
      status: expired ? 'expired' : 'open',
    };
  const sign = direction(event);
  const outcomes = WHAT_IF_HORIZONS.flatMap((sessions): WhatIfOutcome[] => {
    const later = closes[baseAt + sessions];
    if (!later) return [];
    const move = later.close / base.close - 1;
    return [
      {
        sessions,
        session: isoDay(later.session),
        close: later.close,
        effectUsd: cents(sign * event.usd * move),
        effectPct: Math.round(sign * move * 1000) / 10,
      },
    ];
  });
  const complete = outcomes.length === WHAT_IF_HORIZONS.length;
  return {
    baseSession: isoDay(base.session),
    baseClose: base.close,
    outcomes,
    status: complete ? 'done' : expired ? 'expired' : 'open',
  };
}

export interface WhatIfGroup {
  kind: WhatIfKind;
  side: 'buy' | 'sell';
  /** Events with a close {@link SUMMARY_HORIZON} sessions later. */
  measured: number;
  helped: number;
  hurt: number;
  /** Sum of their effects: positive means doing it beat the opposite. */
  effectUsd: number;
}

/**
 * Totals by kind and side at {@link SUMMARY_HORIZON} sessions, so a pattern
 * (skipped buys that kept rising, sales that bounced) shows across trades
 * rather than in one lucky or unlucky case.
 */
export function whatIfSummary(
  rows: (Pick<WhatIfEvent, 'kind' | 'side'> & { outcomes: WhatIfOutcome[] })[],
): WhatIfGroup[] {
  const groups = new Map<string, WhatIfGroup>();
  for (const row of rows) {
    const at = row.outcomes.find((o) => o.sessions === SUMMARY_HORIZON);
    if (!at) continue;
    const key = `${row.kind}:${row.side}`;
    const group = groups.get(key) ?? {
      kind: row.kind,
      side: row.side,
      measured: 0,
      helped: 0,
      hurt: 0,
      effectUsd: 0,
    };
    group.measured += 1;
    if (at.effectUsd > 0) group.helped += 1;
    if (at.effectUsd < 0) group.hurt += 1;
    group.effectUsd = cents(group.effectUsd + at.effectUsd);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** A stored row as the agent reads it: the event, the close before it and what followed. */
export interface WhatIfRecordRow {
  kind: WhatIfKind;
  side: 'buy' | 'sell';
  asset: string;
  usdcRaw: bigint;
  eventAt: Date;
  status: WhatIfStatus;
  baseSession: string | null;
  baseClose: number | null;
  outcomes: WhatIfOutcome[];
}

/**
 * The agent's what-ifs: totals by kind and side over every row, then the
 * newest `limit` rows. `waiting` rows have not reached every horizon yet.
 */
export function whatIfRecords(rows: WhatIfRecordRow[], limit: number) {
  return {
    measuredAtSessions: SUMMARY_HORIZON,
    summary: whatIfSummary(rows),
    recent: rows.slice(0, limit).map((r) => ({
      at: r.eventAt.toISOString(),
      kind: r.kind,
      side: r.side,
      asset: r.asset,
      usd: cents(toUsd(r.usdcRaw)),
      waiting: r.status === 'open',
      baseSession: r.baseSession,
      baseClose: r.baseClose,
      after: r.outcomes,
    })),
    moreRecent: Math.max(0, rows.length - limit),
  };
}
