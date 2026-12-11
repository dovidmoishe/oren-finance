import { describe, expect, it } from "vitest";
import { redirectPath } from "@/lib/x-card-redirect";

describe("a replaced card's redirect", () => {
  it("goes to the current card without a query when there are no campaign tags", () => {
    expect(redirectPath("abcdefghijkl", {})).toBe("/card/abcdefghijkl");
    expect(redirectPath("abcdefghijkl", { ref: "zyxwvutsrqpo", fbclid: "x", utm_source: undefined })).toBe("/card/abcdefghijkl");
  });

  it("keeps only utm_* tags, and the first value of a repeated one", () => {
    const path = redirectPath("abcdefghijkl", {
      utm_source: ["x", "spam"],
      utm_medium: "social",
      utm_campaign: "x_card",
      utm_content: "hero",
      utm_term: "stocks",
      ref: "zyxwvutsrqpo",
      next: "https://evil.example",
    });
    const url = new URL(path, "https://oren.finance");
    expect(url.pathname).toBe("/card/abcdefghijkl");
    expect([...url.searchParams]).toEqual([
      ["utm_source", "x"],
      ["utm_medium", "social"],
      ["utm_campaign", "x_card"],
      ["utm_content", "hero"],
      ["utm_term", "stocks"],
    ]);
  });

  it("drops empty tags", () => {
    expect(redirectPath("abcdefghijkl", { utm_source: "", utm_medium: [] })).toBe("/card/abcdefghijkl");
  });
});
