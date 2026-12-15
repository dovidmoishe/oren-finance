import { describe, expect, it } from "vitest";
import type { AgentTag as ApiAgentTag, StrategyRunSummary, StrategyRunView } from "@oren/contracts/strategies";
import type { AgentTag, RunSummary } from "@/lib/agents";
import type { RunView } from "@/lib/strategies";

/**
 * The app parses these wire types with its own schemas in `lib/agents.ts` and
 * `lib/strategy-schemas.ts`. This pins the schemas to the contract: if either
 * side changes, `tsc` fails here instead of a parse failing at runtime.
 */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/**
 * Every run the API sends fits the app's: the app drops the book's bookkeeping
 * fields, and also accepts "watch" events, which the API records
 * (`strategy-watch.store.ts`) though its `RunEventType` does not list them.
 */
type Fits<A, B> = [A] extends [B] ? true : false;

const sameTag: Same<AgentTag, ApiAgentTag> = true;
const summaryFits: Fits<StrategyRunSummary, RunSummary> = true;
const viewFits: Fits<StrategyRunView, RunView> = true;

describe("agents contract", () => {
  it("matches the API's agent tag, run summary and run view", () => {
    expect([sameTag, summaryFits, viewFits]).toEqual([true, true, true]);
  });
});
