/**
 * What a paper trade or skipped order would have done the other way. Kept in
 * `strategy_what_ifs` and read only by the API's agent tools, so it is not a
 * wire type shared with the apps.
 */
export type WhatIfKind = 'fill' | 'skip';
export type WhatIfStatus = 'open' | 'done' | 'expired';

export interface WhatIfOutcome {
  /** Trading sessions after the close the event came after. */
  sessions: number;
  /** That session (YYYY-MM-DD). */
  session: string;
  close: number;
  /** What doing it, rather than the opposite, has gained (positive) or cost (negative), in USD, before trading costs. */
  effectUsd: number;
  effectPct: number;
}
