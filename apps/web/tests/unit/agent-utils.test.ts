import { describe, expect, it } from "vitest";
import { contextTicker, pageContext, promptSuggestions } from "@/components/agent/agent-utils";

describe("agent page context", () => {
  it("recognizes investing routes and never labels settings as a portfolio", () => {
    for (const path of ["/app", "/app/portfolio", "/app/overview"]) expect(pageContext(path)?.page).toBe("dashboard");
    for (const page of ["markets", "explore", "vault", "activity", "calendar", "leaderboard"]) {
      expect(pageContext(`/app/${page}`)?.page).toBe(page);
    }
    expect(pageContext("/app/news")?.page).toBe("explore");
    expect(pageContext("/app/stocks/stock%3Anvda")).toEqual({ page: "stock", assetId: "stock:nvda" });
    for (const path of ["/app/settings", "/app/settings/preferences", "/app/settings/connections", "/app/stocks/%ZZ", "/application", "/app/markets-extra"]) {
      expect(pageContext(path)).toBeUndefined();
    }
  });

  it("labels a stock only with data belonging to the current route", () => {
    const stock = { assetId: "aapl", ticker: "AAPL" };
    expect(contextTicker({ page: "stock", assetId: "aapl" }, stock)).toBe("AAPL");
    expect(contextTicker({ page: "stock", assetId: "nvda" }, stock)).toBeUndefined();
    expect(contextTicker({ page: "markets" }, stock)).toBeUndefined();
    expect(contextTicker({ page: "stock" })).toBeUndefined();
  });

  it("suggests asking for sourced public opinion on the selected stock", () => {
    const suggestions = promptSuggestions({ page: "stock", assetId: "nvda" }, "NVDA");
    expect(suggestions).toContain("What are people saying about NVDA?");
    expect(suggestions).toHaveLength(4);
  });
});
