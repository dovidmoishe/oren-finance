import { z } from "zod";
import type { MessageKey } from "@/i18n/i18n";
import type { RunView } from "./strategies";
import { priceModeSchema } from "./strategy-prices";
import { runEventTypeSchema, runStatusSchema, runViewSchema } from "./strategy-schemas";

/**
 * The user's agents: each is a paper run (`GET /me/strategy-runs`) following
 * a playbook (a strategy version). Parsed here before the pages trust them.
 * Mirrors `StrategyRunSummary` in `apps/api/types/strategies.ts`.
 */

/** Longest agent name the API keeps, after trimming. */
export const AGENT_NAME_MAX = 40;


const runSummarySchema = z.object({
  id: z.string(),
  versionId: z.string(),
  name: z.string(),
  strategyName: z.string(),
  openFindings: z.number().int().nonnegative(),
  latest: z.object({ type: runEventTypeSchema, explanation: z.string(), at: z.string() }).nullable(),
  version: z.number(),
  mode: z.enum(["paper", "live"]),
  priceMode: priceModeSchema.default("stock"),
  assets: z.array(z.string()),
  status: runStatusSchema,
  holdReasons: z.array(z.string()),
  valueUsd: z.number().nullable(),
  startingUsd: z.number().nullable(),
  lastDecisionAt: z.string().nullable(),
  createdAt: z.string(),
});

export type RunSummary = z.infer<typeof runSummarySchema>;

export const parseRunSummaries = (body: unknown): RunSummary[] => z.object({ runs: z.array(runSummarySchema) }).parse(body).runs;

/** `GET /me/strategy-runs/:id`, parsed whole; throws on a malformed run. */
export const parseRunView = (body: unknown): RunView => runViewSchema.parse(body);

const agentTagSchema = z.object({
  /** The run id. */
  id: z.string().min(1),
  name: z.string().min(1),
});

/**
 * One of the user's agents (a paper run), as chat shows it. The app's only
 * definition: `tests/unit/agents-contract.test.ts` pins it to `AgentTag` in
 * `apps/api/types/agent.ts`, since the app image builds without `apps/api/`.
 */
export type AgentTag = z.infer<typeof agentTagSchema>;

/** The `agent` on a chat message; undefined when absent or malformed (older messages have none). */
export function parseAgentTag(value: unknown): AgentTag | undefined {
  const parsed = agentTagSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** `PUT /me/strategy-runs/:id/name`: null when the name was reset to the playbook's. */
export const parseRename = (body: unknown): { name: string | null } => z.object({ name: z.string().nullable() }).parse(body);

/** The name as the API will keep it: spaces collapsed and trimmed. Blank resets it. */
export const normalizeAgentName = (name: string) => name.replace(/\s+/g, " ").trim();

/** What the status dot shows: running, paused (by the user or held at a limit) or ended. */
export type AgentState = "running" | "paused" | "ended";

export function agentState(run: Pick<RunSummary, "status">): AgentState {
  return run.status === "ended" ? "ended" : run.status === "held" ? "paused" : "running";
}

export const AGENT_STATE_LABEL: Record<AgentState, MessageKey> = {
  running: "agents.state.running",
  paused: "agents.state.paused",
  ended: "agents.state.ended",
};

/** The first letter of a name, for the avatar; "?" when it has none. */
export function monogram(name: string) {
  const first = Array.from(name.trim())[0];
  return first ? first.toLocaleUpperCase() : "?";
}

/** True when a hold reason says the user paused the agent (the API writes "Paused …"). */
export const isPaused = (holdReasons: string[]) => holdReasons.some((r) => r.startsWith("Paused"));

/**
 * The card's one line: the latest recorded explanation, verbatim; else why it
 * is held; else null, and the card says it waits for its first check.
 */
export function agentLine(run: Pick<RunSummary, "latest" | "holdReasons">): string | null {
  return run.latest?.explanation ?? run.holdReasons[0] ?? null;
}

/** Running and paused agents first, newest first; ended ones apart. */
export function splitAgents(runs: RunSummary[]) {
  const byNewest = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { active: byNewest.filter((r) => r.status !== "ended"), ended: byNewest.filter((r) => r.status === "ended") };
}

/** An edit to a run's settings or limits, with the values it started from. */
export interface Draft<T> {
  from: T;
  value: T;
}

/**
 * The draft while the run still has the values it was edited from; null once
 * they changed (a finding applied, a save elsewhere), so a form never offers
 * to write back values from before.
 */
export function currentDraft<T>(draft: Draft<T> | null, current: T): T | null {
  return draft && JSON.stringify(draft.from) === JSON.stringify(current) ? draft.value : null;
}
