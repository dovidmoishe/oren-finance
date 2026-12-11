// The Watcher (docs/strategy-templates.md, section 10): what it found on a run.
import type { StrategyRunProposal } from './strategy-drafts';

export const FINDING_KINDS = [
  'limit_stop',
  'drawdown_near',
  'daily_loss_near',
  'costs_near',
  'idle_cash',
  'skips_repeat',
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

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
