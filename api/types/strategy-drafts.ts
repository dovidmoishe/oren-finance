import type { PeriodRow, RulesCard, RunLimitsDoc } from './strategies';

/**
 * Strategy drafts: a user's trading idea from chat, written into strategy
 * code in the background and tested against the gates
 * (docs/chat-strategy-authoring.md, section 2). Paper only.
 */

export type StrategyDraftStatus = 'drafting' | 'gated' | 'declined' | 'failed';

/** What the author is doing now, built from recorded turns and tool calls. */
export interface StrategyDraftProgress {
  step: 'queued' | 'writing' | 'testing' | 'fixing' | 'saving' | 'done';
  /** Distinct versions of the code tested so far. */
  draft: number;
  turn: number;
  /** Plain label for the card, such as "draft 2 · running the gates". */
  label: string;
  updatedAt: string;
}

/** `GET /me/strategy-drafts/:id`. */
export interface StrategyDraftView {
  id: string;
  status: StrategyDraftStatus;
  thesis: string;
  assets: string[];
  cadence: string | null;
  /** The version this draft revises, for "change something". */
  revisesVersionId: string | null;
  /** Why it was declined or failed, in one plain sentence. */
  reason: string | null;
  progress: StrategyDraftProgress | null;
  versionId: string | null;
  /** The model that wrote it, such as `gpt-5.5`. */
  authorModel: string;
  discarded: boolean;
  createdAt: string;
  updatedAt: string;
  /** Set once gated: the rules card, the backtest by period and the limits a run starts with. */
  result: {
    card: RulesCard;
    periods: PeriodRow[];
    stressYears: PeriodRow[];
    defaultLimits: RunLimitsDoc;
    limitLines: string[];
  } | null;
}

/** Artifact data for a draft in chat. The card polls the draft for the rest. */
export interface StrategyDraftArtifact {
  draftId: string;
  status: StrategyDraftStatus;
  thesis: string;
  assets: string[];
  authorModel: string;
  revisesVersionId: string | null;
}

/** A change to a run's params or limits that only the user can apply. */
export interface StrategyRunProposal {
  runId: string;
  name: string;
  /** Changed params only, each within the version's bounds. */
  params: {
    name: string;
    label: string;
    from: number | string | null;
    to: number | string;
  }[];
  /** The full new params document, ready for `PUT /me/strategy-runs/:id/params`. */
  nextParams: Record<string, number | string> | null;
  /** Limit lines before and after, when limits change. */
  limits: { from: string[]; to: string[] } | null;
  /** The full new limits document, ready for `PUT /me/strategy-runs/:id/limits`. */
  nextLimits: RunLimitsDoc | null;
  /**
   * Each limit field that changes, with its value when the proposal was made,
   * so applying it later changes only these and refuses if the user has
   * changed them since. Absent on proposals made before it existed.
   */
  limitChanges?: {
    field: string;
    from: number | null;
    to: number | null;
  }[];
  reason: string;
}
