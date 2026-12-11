// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  apportion,
  basketFailure,
  basketPlan,
  basketProblem,
  basketRequest,
  parseBasketAmount,
  readBasketAmount,
  takeBasketIntent,
  parseXCardBasketResponse,
  previewSplit,
} from "@/lib/x-card-basket";
import { ApiError } from "@/services/api-client";
import type { XCard } from "@/types/x-card";

const picks: XCard["picks"] = [
  { assetId: "nvda", ticker: "NVDA", name: "NVIDIA", posts: 6 },
  { assetId: "sbux", ticker: "SBUX", name: "Starbucks", posts: 4 },
  { assetId: "tsla", ticker: "TSLA", name: "Tesla", posts: 3 },
];
const aiCard = {
  picks,
  basket: {
    source: "ai" as const,
    weights: [
      { assetId: "nvda", weightPercent: 50, reason: "Most of the posts are about building with AI." },
      { assetId: "sbux", weightPercent: 30 },
      { assetId: "tsla", weightPercent: 20 },
    ],
  },
};
const all = new Set(["nvda", "sbux", "tsla"]);

describe("the X card basket preview", () => {
  it("uses the card's split, and an even one when the card has none or it misses a stock", () => {
    const plan = basketPlan(aiCard);
    expect(plan.source).toBe("ai");
    expect(plan.rows.map((row) => row.weightPercent)).toEqual([50, 30, 20]);
    expect(plan.rows[0].reason).toMatch(/building with AI/);

    expect(basketPlan({ picks }).source).toBe("equal");
    const partial = basketPlan({ picks, basket: { source: "ai", weights: aiCard.basket.weights.slice(0, 2) } });
    expect(partial.source).toBe("equal");
    expect(previewSplit(partial.rows, all, 10).map((row) => row.weightPercent)).toEqual([34, 33, 33]);
  });

  it("splits the amount in cents along the weights, adding up exactly", () => {
    const rows = previewSplit(basketPlan(aiCard).rows, all, 25);
    expect(rows.map((row) => row.amountUsd)).toEqual([12.5, 7.5, 5]);
    const odd = previewSplit(basketPlan({ picks }).rows, all, 10);
    expect(odd.map((row) => row.amountUsd)).toEqual([3.34, 3.33, 3.33]);
    expect(apportion([1, 1, 1], 1000).reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it("renormalises the weights over the kept stocks only", () => {
    const rows = previewSplit(basketPlan(aiCard).rows, new Set(["nvda", "sbux"]), 80);
    expect(rows[2]).toEqual({ assetId: "tsla", kept: false });
    expect(rows.slice(0, 2).map((row) => row.weightPercent)).toEqual([63, 37]);
    expect(rows.slice(0, 2).map((row) => row.amountUsd)).toEqual([50, 30]);
  });

  it("shows no amounts, rather than zero, when the amount isn't valid", () => {
    const rows = previewSplit(basketPlan(aiCard).rows, all, undefined);
    expect(rows.every((row) => row.amountUsd === undefined)).toBe(true);
    expect(rows.map((row) => row.weightPercent)).toEqual([50, 30, 20]);
  });

  it("reads typed amounts and enforces $1 per kept stock", () => {
    expect(parseBasketAmount("25")).toBe(25);
    expect(parseBasketAmount(" $12,5 ")).toBe(12.5);
    expect(parseBasketAmount("10.1299")).toBe(10.13);
    expect(parseBasketAmount("10.129")).toBeUndefined();
    expect(parseBasketAmount("")).toBeUndefined();
    expect(parseBasketAmount("abc")).toBeUndefined();
    expect(parseBasketAmount("-3")).toBeUndefined();
    // A comma is a decimal point only with 1-2 digits after it; groups of three are thousands.
    expect(parseBasketAmount("1,000")).toBe(1000);
    expect(parseBasketAmount("1,000.50")).toBe(1000.5);
    expect(parseBasketAmount("1.000,50")).toBe(1000.5);
    expect(parseBasketAmount("1,00")).toBe(1);
    expect(readBasketAmount("1,0000")).toEqual({ ok: false, reason: "ambiguous" });
    expect(readBasketAmount("10.000")).toEqual({ ok: false, reason: "ambiguous" });
    expect(readBasketAmount("10.00")).toEqual({ ok: true, usd: 10 });
    expect(readBasketAmount("1.000.000")).toEqual({ ok: true, usd: 1_000_000 });
    expect(readBasketAmount("12,345,6")).toEqual({ ok: false, reason: "ambiguous" });
    expect(readBasketAmount("  ")).toEqual({ ok: false, reason: "empty" });
    expect(readBasketAmount("abc")).toEqual({ ok: false, reason: "invalid" });
    expect(basketProblem(2, 3)).toBe("belowMinimum");
    expect(basketProblem(3, 3)).toBeUndefined();
    expect(basketProblem(2, 2)).toBeUndefined();
    expect(basketProblem(undefined, 3)).toBe("invalidAmount");
    expect(basketProblem(50, 0)).toBe("noStocks");
  });

  it("sends assetIds only when some stocks were left out", () => {
    const rows = basketPlan(aiCard).rows;
    expect(basketRequest(rows, all, 25)).toEqual({ amountUsd: 25 });
    expect(basketRequest(rows, new Set(["tsla", "nvda"]), 25)).toEqual({ amountUsd: 25, assetIds: ["nvda", "tsla"] });
  });

});

describe("the saved sheet", () => {
  it("is cleared by any read, even for another card", () => {
    window.sessionStorage.setItem("oren.card.basket", JSON.stringify({ cardId: "other", amount: "40", unticked: [], at: Date.now() }));
    expect(takeBasketIntent("abcdefghijkl")).toBeUndefined();
    expect(window.sessionStorage.getItem("oren.card.basket")).toBeNull();
  });
});

describe("the X card basket response", () => {
  const basket = {
    id: "basket-1",
    totalAmountUsd: 25,
    createdAt: "2026-12-09T00:00:00.000Z",
    allocations: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", amountUsd: 25, weightPercent: 100, extra: true }],
    marketSession: { state: "nope" },
  };

  it("keeps the known fields and drops a malformed market session", () => {
    const parsed = parseXCardBasketResponse({ basket, dropped: [{ assetId: "sbux", ticker: "SBUX", name: "Starbucks" }] });
    expect(parsed.dropped).toEqual([{ assetId: "sbux", ticker: "SBUX", name: "Starbucks" }]);
    expect(parseXCardBasketResponse({ basket }).dropped).toEqual([]);
    const parsedBasket = parsed.basket;
    expect(parsedBasket.allocations).toEqual([{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", amountUsd: 25, weightPercent: 100 }]);
    expect(parsedBasket.marketSession).toBeUndefined();
  });

  it("throws on a malformed basket", () => {
    expect(() => parseXCardBasketResponse(basket)).toThrow();
    expect(() => parseXCardBasketResponse({ basket: { ...basket, totalAmountUsd: "25" } })).toThrow();
    expect(() => parseXCardBasketResponse({ basket: { ...basket, allocations: [] } })).toThrow();
    expect(() => parseXCardBasketResponse({ basket: { ...basket, allocations: [{ assetId: "nvda" }] } })).toThrow();
    expect(() => parseXCardBasketResponse({ basket, dropped: [{ assetId: "sbux" }] })).toThrow();
  });

  it("tells previews, server refusals and other failures apart", () => {
    expect(basketFailure(new ApiError("Financial execution is disabled in previews.", 403, { code: "PREVIEW_EXECUTION_DISABLED" }))).toEqual({ kind: "preview" });
    expect(basketFailure(new ApiError("amountUsd must be at least 3", 400))).toEqual({ kind: "server", message: "amountUsd must be at least 3" });
    expect(basketFailure(new ApiError("Enter at least $3 for these 3 stocks.", 400))).toEqual({ kind: "refused", reason: "tooSmall" });
    expect(basketFailure(new ApiError("Only stocks on this card can go in its basket.", 400))).toEqual({ kind: "refused", reason: "notOnCard" });
    expect(basketFailure(new ApiError("None of this card's stocks can be traded right now.", 400))).toEqual({ kind: "refused", reason: "noneTradable" });
    expect(basketFailure(new ApiError("Unauthorized", 401))).toEqual({ kind: "refused", reason: "signIn" });
    expect(basketFailure(new ApiError("Card not found", 404))).toEqual({ kind: "refused", reason: "cardGone" });
    expect(basketFailure(new ApiError("Too many requests. Try again shortly.", 429))).toEqual({ kind: "refused", reason: "rateLimited" });
    expect(basketFailure(new ApiError("Internal", 500))).toEqual({ kind: "failed" });
    expect(basketFailure(new Error("Unexpected basket response"))).toEqual({ kind: "failed" });
  });
});
