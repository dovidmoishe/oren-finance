import type { StrategyDraftProgress, StrategyDraftView } from "@oren/contracts/strategy-drafts";

/** Strategy drafts from chat. The wire types are defined in packages/contracts. */

export type { StrategyDraftView };
export type DraftStep = StrategyDraftProgress["step"];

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
