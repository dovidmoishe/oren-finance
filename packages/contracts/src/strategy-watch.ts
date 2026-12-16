// The Watcher (docs/strategy-templates.md, section 10): what it found on a run.
import type { StrategyRunProposal } from './strategy-drafts';

export const FINDING_KINDS = [
  'limit_stop',
  'drawdown_near',
  'daily_loss_near',
  // Retired with the trading-cost budget: kept so stored findings still read,
  // and listed in WATCH_KINDS so the next watch resolves any left open.
  'costs_near',
  'idle_cash',
  'skips_repeat',
  'drift',
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

/** Kinds the daily watch raises and resolves; `drift` belongs to the monthly retest. */
export const WATCH_KINDS: readonly FindingKind[] = [
  'limit_stop',
  'drawdown_near',
  'daily_loss_near',
  'costs_near',
  'idle_cash',
  'skips_repeat',
];

export const FINDING_STATUSES = [
  'open',
  'dismissed',
  'applied',
  'resolved',
] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/** Numbers a finding was raised on. Only these may appear in its note. */
export type FindingFacts = Record<string, number | string | null>;

/** A finding as the web app and the chat agent read it. */
export interface RunFindingView {
  id: string;
  kind: FindingKind;
  status: FindingStatus;
  facts: FindingFacts;
  note: string;
  /** `template`, or the gateway model that wrote the note. */
  noteModel: string;
  proposal: StrategyRunProposal | null;
  openedAt: string;
  seenAt: string;
}
