import { describe, expect, it } from "vitest";
import type { AgentTag as ApiAgentTag } from "../../../api/types/agent";
import type { StrategyRunSummary, StrategyRunView } from "../../../api/types/strategies";
import type { AgentTag, RunSummary } from "@/lib/agents";
import type { RunView } from "@/lib/strategies";

/**
 * The app image builds from `apps/web/` alone, so its schemas in `lib/agents.ts`
 * and `lib/strategy-schemas.ts` are its own definitions of these wire types.
 * This pins them to the API's: if either side changes, `tsc` fails here.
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
