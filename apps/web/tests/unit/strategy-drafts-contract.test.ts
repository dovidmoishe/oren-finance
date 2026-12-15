import { describe, expect, it } from "vitest";
import type { StrategyDraftView as ApiDraftView } from "../../../api/types/strategy-drafts";
import type { StrategyDraftView } from "@/lib/strategy-drafts";

/**
 * The app image builds from `apps/web/` alone, so it keeps its own copy of the
 * draft wire type. This pins that copy to the API's: if either side changes,
 * `tsc` fails here instead of the card breaking at runtime.
 */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameDraft: Same<StrategyDraftView, ApiDraftView> = true;

describe("strategy draft contract", () => {
  it("matches the API's StrategyDraftView", () => {
    expect(sameDraft).toBe(true);
  });
});
