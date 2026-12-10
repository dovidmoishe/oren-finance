import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cardImagePath,
  cardNumber,
  cardRarity,
  displayName,
  isCardId,
  makeYoursPath,
  parseCreateXCardResponse,
  parseMyXCard,
  parseXCard,
  shareIntentUrl,
  shareText,
  withArticle,
} from "@/lib/x-card";

const card = { id: "abcdefghijkl", username: "dave", name: "", picks: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", posts: 3 }, { assetId: "sbux", ticker: "SBUX", name: "Starbucks", posts: 2 }, { assetId: "tsla", ticker: "TSLA", name: "Tesla", posts: 1 }] };

describe("X card sharing", () => {
  it("prefills a post with cashtags and links the card", () => {
    expect(shareText(card)).toBe(`My X timeline in stocks: $NVDA $SBUX $TSLA\n\nPulled ${withArticle(cardRarity(card.id))} card. What's yours?`);
    const intent = new URL(shareIntentUrl(card));
    expect(intent.origin + intent.pathname).toBe("https://x.com/intent/post");
    expect(intent.searchParams.get("url")).toBe("https://oren.finance/card/abcdefghijkl?utm_source=x&utm_medium=social&utm_campaign=x_card");
    expect(intent.searchParams.get("text")).toMatch(/\$NVDA \$SBUX \$TSLA/);
  });

  it("builds card paths, checks ids and names the owner", () => {
    expect(cardImagePath("abcdefghijkl", true)).toBe("/card/abcdefghijkl/image?download=1");
    expect(isCardId("abcdefghijkl")).toBe(true);
    expect(isCardId("../../etc/pw")).toBe(false);
    expect(displayName(card)).toBe("@dave");
    expect(displayName({ ...card, name: " Dave " })).toBe("Dave");
  });

  it("draws rarity from the card id, roughly at the stated odds", () => {
    expect(cardRarity("abcdefghijkl")).toBe(cardRarity("abcdefghijkl"));
    const counts: Record<string, number> = {};
    for (let i = 0; i < 20_000; i++) {
      const rarity = cardRarity(`card${String(i).padStart(8, "0")}`);
      counts[rarity] = (counts[rarity] ?? 0) + 1;
    }
    expect(counts.Common).toBeGreaterThan(9_000);
    expect(counts.Common).toBeLessThan(11_000);
    expect(counts.Legendary).toBeGreaterThan(100);
    expect(counts.Legendary).toBeLessThan(320);
    expect(withArticle("Epic")).toBe("an Epic");
    expect(withArticle("Uncommon")).toBe("an Uncommon");
    expect(withArticle("Rare")).toBe("a Rare");
    expect(cardNumber(42)).toBe("#0042");
  });

  it("says when a card came from interests, and credits the referring card", () => {
    expect(shareText({ ...card, source: "interests" })).toMatch(/^My Oren card: \$NVDA \$SBUX \$TSLA/);
    expect(makeYoursPath("abcdefghijkl")).toBe("/card?ref=abcdefghijkl");
  });
});

const wire = { ...card, number: 7, source: "posts", postsRead: 30, createdAt: "2026-12-01T00:00:00.000Z", label: "Builder", picks: [{ ...card.picks[0], theme: "GPUs", extra: 1 }] };

describe("parseXCard", () => {

  it("keeps a well-formed card and drops unknown fields", () => {
    expect(parseXCard(wire)).toEqual({ ...wire, picks: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", posts: 3, theme: "GPUs" }] });
  });

  it("refuses a card whose shape is wrong", () => {
    for (const broken of [null, [], { ...wire, id: "../x" }, { ...wire, source: "rumours" }, { ...wire, picks: [{ ticker: "NVDA" }] }, { ...wire, number: "7" }])
      expect(parseXCard(broken)).toBeUndefined();
  });

  it("keeps a well-formed basket plan", () => {
    const basket = { source: "ai", weights: [{ assetId: "nvda", weightPercent: 100, reason: "GPU posts", extra: 1 }] };
    expect(parseXCard({ ...wire, basket })?.basket).toEqual({ source: "ai", weights: [{ assetId: "nvda", weightPercent: 100, reason: "GPU posts" }] });
  });

  it("drops a malformed basket plan but keeps the card", () => {
    const weight = { assetId: "nvda", weightPercent: 100 };
    for (const basket of [
      null,
      { source: "magic", weights: [weight] },
      { source: "equal", weights: [] },
      { source: "equal", weights: [{ ...weight, weightPercent: 33.3 }] },
      { source: "equal", weights: [{ ...weight, weightPercent: "100" }] },
      { source: "equal", weights: [{ ...weight, assetId: "aapl" }] },
    ]) {
      const parsed = parseXCard({ ...wire, basket });
      expect(parsed?.id).toBe(wire.id);
      expect(parsed && "basket" in parsed).toBe(false);
    }
  });
});

describe("authenticated card responses", () => {
  it("parses the account's card and whether X is linked", () => {
    expect(parseMyXCard({ xLinked: false })).toEqual({ xLinked: false });
    expect(parseMyXCard({ xLinked: true, card: wire }).card?.id).toBe(wire.id);
    for (const broken of [null, {}, { xLinked: "yes" }, { xLinked: true, card: { ...wire, id: "../x" } }]) expect(() => parseMyXCard(broken)).toThrow();
  });

  it("parses each create status and refuses unknown ones", () => {
    expect(parseCreateXCardResponse({ status: "ready", card: wire })).toEqual({ status: "ready", card: parseXCard(wire) });
    for (const status of ["link_x", "busy", "no_posts", "no_match", "unavailable"]) expect(parseCreateXCardResponse({ status, card: wire })).toEqual({ status });
    for (const broken of [null, { status: "ready" }, { status: "ready", card: { ...wire, picks: "x" } }, { status: "done" }]) expect(() => parseCreateXCardResponse(broken)).toThrow();
  });
});

describe("X card wire types", () => {
  // The web app's Docker build cannot import from api/, so the types are copied; keep them identical.
  it("match the API's definitions", () => {
    const body = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\n").slice(1).join("\n");
    expect(body("../../types/x-card.ts")).toBe(body("../../../api/types/x-card.ts"));
  });
});
