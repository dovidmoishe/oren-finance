import type { RulesCard, RunLimits } from "./strategies";

/**
 * Strategy drafts from chat. A copy of `apps/api/types/strategy-drafts.ts`, since
 * the app image builds without `apps/api/`; `tests/unit/strategy-drafts-contract.test.ts`
 * fails the typecheck if the two ever differ.
 */

export type DraftStatus = "drafting" | "gated" | "declined" | "failed";

/** A strategy's or buy-and-hold's numbers over one window. */
export interface WindowStats {
  returnPct: number;
  cagrPct: number;
  maxDrawdownPct: number;
  investedPct: number;
  changesPerYear?: number;
}

export interface DraftPeriod {
  label: string;
  from: string;
  to: string;
  strategy: WindowStats | null;
  buyAndHold: WindowStats | null;
}

export type DraftStep = "queued" | "writing" | "testing" | "fixing" | "saving" | "done";

export interface StrategyDraftView {
  id: string;
  status: DraftStatus;
  thesis: string;
  assets: string[];
  cadence: string | null;
  revisesVersionId: string | null;
  reason: string | null;
  progress: { step: DraftStep; draft: number; turn: number; label: string; updatedAt: string } | null;
  versionId: string | null;
  authorModel: string;
  discarded: boolean;
  createdAt: string;
  updatedAt: string;
  result: {
    card: RulesCard;
    periods: DraftPeriod[];
    stressYears: DraftPeriod[];
    defaultLimits: RunLimits;
    limitLines: string[];
  } | null;
}

const STATUSES: readonly string[] = ["drafting", "gated", "declined", "failed"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks the fields the card branches on before trusting the rest. */
export function parseDraftView(value: unknown): StrategyDraftView {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.status !== "string" ||
    !STATUSES.includes(value.status) ||
    typeof value.thesis !== "string" ||
    !Array.isArray(value.assets) ||
    typeof value.authorModel !== "string" ||
    typeof value.discarded !== "boolean"
  )
    throw new Error("Unexpected strategy draft response");
  const result = value.result;
  if (result !== null && (!isRecord(result) || !isRecord(result.card) || !Array.isArray(result.periods) || !isRecord(result.defaultLimits)))
    throw new Error("Unexpected strategy draft response");
  // The fields the card reads are checked above; the rest is shown as text.
  return value as unknown as StrategyDraftView;
}

/** A model id as people know it, such as "GPT-5.5" or "Claude Opus 5.5". */
export function modelLabel(id: string) {
  const bare = id.replace(/^.*\//, "");
  const claude = /^claude-(\w+)-(\d+)-(\d+)$/i.exec(bare);
  if (claude) return `Claude ${claude[1][0].toUpperCase()}${claude[1].slice(1)} ${claude[2]}.${claude[3]}`;
  if (/^gpt-/i.test(bare)) return bare.replace(/^gpt/i, "GPT");
  return bare;
}
