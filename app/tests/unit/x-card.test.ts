import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cardHero,
  cardImagePath,
  cardNumber,
  cardRarity,
  clip,
  displayName,
  heroSize,
  isCardId,
  makeYoursPath,
  meanwhileLines,
  parseCreateXCardResponse,
  parseOptOutResponse,
  parseXCard,
  parseXCardWall,
  ownerLineSize,
  readHandle,
  retryWait,
  shareCaption,
  shareIntentUrl,
  shareText,
  withArticle,
} from "@/lib/x-card";

const card = { id: "abcdefghijkl", username: "dave", name: "", picks: [{ assetId: "nvda", ticker: "NVDA", name: "NVIDIA", posts: 3 }, { assetId: "sbux", ticker: "SBUX", name: "Starbucks", posts: 2 }, { assetId: "tsla", ticker: "TSLA", name: "Tesla", posts: 1 }] };

describe("X card sharing", () => {
  it("speaks in the first person for a card made in this browser, tagging Oren", () => {
    expect(shareText(card, true)).toBe("my X timeline in stocks, by @orenfinance_\n\n$NVDA $SBUX $TSLA\n\nget yours:");
    const intent = new URL(shareIntentUrl(card, true));
    expect(intent.origin + intent.pathname).toBe("https://x.com/intent/post");
    expect(intent.searchParams.get("text")).toBe(shareText(card, true));
    // The link follows "get yours:" as the intent's url, or as the caption's next line.
    expect(intent.searchParams.get("url")).toBe("https://oren.finance/card/abcdefghijkl?utm_source=x&utm_medium=social&utm_campaign=x_card");
    expect(shareCaption(card, true)).toBe(`${shareText(card, true)}\nhttps://oren.finance/card/abcdefghijkl?utm_source=x&utm_medium=social&utm_campaign=x_card`);
  });

  it("names someone else's handle without an @, so the account isn't pinged", () => {
    expect(shareText(card, false)).toBe("dave's X timeline in stocks, by @orenfinance_\n\n$NVDA $SBUX $TSLA\n\nget yours:");
    expect(shareText(card, false)).not.toContain("@dave");
  });

  it("calls an interests card an Oren card", () => {
    expect(shareText({ ...card, source: "interests" }, true)).toBe("my Oren card, by @orenfinance_\n\n$NVDA $SBUX $TSLA\n\nget yours:");
    expect(shareText({ ...card, source: "interests" }, false)).toBe("dave's Oren card, by @orenfinance_\n\n$NVDA $SBUX $TSLA\n\nget yours:");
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

  it("credits the referring card", () => {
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

describe("create card responses", () => {
  it("parses each status", () => {
    expect(parseCreateXCardResponse({ status: "ready", card: wire })).toEqual({ status: "ready", card: parseXCard(wire) });
    for (const status of ["busy", "no_posts", "no_match", "not_found", "opted_out", "unavailable"]) expect(parseCreateXCardResponse({ status, card: wire })).toEqual({ status });
    expect(parseCreateXCardResponse({ status: "limited", retryAfterSeconds: 120, extra: 1 })).toEqual({ status: "limited", retryAfterSeconds: 120 });
    expect(parseCreateXCardResponse({ status: "busy", retryable: true })).toEqual({ status: "busy", retryable: true });
  });

  it("refuses unknown statuses, removed ones and a limit without its wait", () => {
    for (const broken of [
      null,
      { status: "ready" },
      { status: "ready", card: { ...wire, picks: "x" } },
      { status: "done" },
      { status: "link_x" },
      { status: "limited" },
      { status: "limited", retryAfterSeconds: "60" },
      { status: "limited", retryAfterSeconds: -1 },
      { status: "limited", retryAfterSeconds: Number.NaN },
      { status: "busy", retryable: "yes" },
      { status: "busy", retryable: false },
    ]) expect(() => parseCreateXCardResponse(broken)).toThrow("Unexpected card response");
  });
});

describe("the wall and opt-out responses", () => {
  it("parses a wall page, leaving off cards in the wrong shape", () => {
    expect(parseXCardWall({ total: 3, cards: [wire, { ...wire, id: "../x" }], next: "cursor-1" })).toEqual({ total: 3, cards: [parseXCard(wire)], next: "cursor-1" });
    expect(parseXCardWall({ total: 0, cards: [] })).toEqual({ total: 0, cards: [] });
    expect(parseXCardWall({ total: 1, cards: [wire], next: null })).toEqual({ total: 1, cards: [parseXCard(wire)] });
  });

  it("refuses a malformed wall page", () => {
    for (const broken of [null, {}, { total: "3", cards: [] }, { total: -1, cards: [] }, { total: 1.5, cards: [] }, { total: 1, cards: {} }, { total: 1, cards: [], next: 7 }, { total: 1, cards: [], next: "" }])
      expect(() => parseXCardWall(broken)).toThrow("Unexpected wall response");
  });

  it("accepts only { ok: true } from an opt-out", () => {
    expect(parseOptOutResponse({ ok: true, extra: 1 })).toEqual({ ok: true });
    for (const broken of [null, {}, { ok: "true" }, { ok: false }]) expect(() => parseOptOutResponse(broken)).toThrow("Unexpected opt-out response");
  });

  it("turns the newest cards into meanwhile lines, without an @", () => {
    expect(meanwhileLines([{ ...card, picks: [] }, card])).toEqual([{ id: "abcdefghijkl", username: "dave", tickers: "$NVDA $SBUX $TSLA" }]);
  });
});

describe("the card face", () => {
  it("leads with the label, or the name on cards made before labels", () => {
    expect(cardHero({ ...card, label: "Coffee-fuelled builder" })).toBe("Coffee-fuelled builder");
    expect(cardHero({ ...card, name: "Dave" })).toBe("Dave");
    expect(cardHero({ ...card, label: "  " })).toBe("@dave");
  });

  it("steps the hero line down for long labels and clips what images can't measure", () => {
    expect(heroSize("Coffee-fuelled builder")).toBe("lg");
    expect(heroSize("Relentless weekend side-project")).toBe("sm");
    expect(heroSize("a".repeat(40))).toBe("sm");
    expect(clip("a".repeat(40), 30)).toBe(`${"a".repeat(29)}…`);
    expect(clip("short", 30)).toBe("short");
  });
});

describe("reading a typed username", () => {
  it("accepts a bare handle, an @handle and profile links", () => {
    for (const typed of ["dave", "@dave", "  @dave  ", "x.com/dave", "https://x.com/dave", "https://www.twitter.com/dave/status/1?s=20", "mobile.twitter.com/@dave", "HTTPS://X.COM/dave#top"]) {
      expect(readHandle(typed)).toBe("dave");
    }
    expect(readHandle("Dave_2026")).toBe("Dave_2026");
  });

  it("rejects what can't be a username, leaving the final say to the server", () => {
    for (const typed of ["", "@", "not a handle", "dave!", "a".repeat(16), "https://example.com/dave", "x.com/"]) expect(readHandle(typed)).toBeUndefined();
  });

  it("treats X's own pages as no account, and reads intent links' screen_name", () => {
    for (const typed of ["x.com/home", "https://x.com/search?q=nvda", "twitter.com/explore", "x.com/i/flow/login", "https://twitter.com/intent/tweet?text=hi"]) expect(readHandle(typed)).toBeUndefined();
    expect(readHandle("https://twitter.com/intent/user?screen_name=dave")).toBe("dave");
  });
});

describe("a limit's wait", () => {
  it("is told in whole minutes up to an hour, then whole hours", () => {
    expect(retryWait(1)).toEqual({ unit: "minutes", count: 1 });
    expect(retryWait(600)).toEqual({ unit: "minutes", count: 10 });
    expect(retryWait(3540)).toEqual({ unit: "minutes", count: 59 });
    expect(retryWait(3600)).toEqual({ unit: "hours", count: 1 });
    expect(retryWait(86_400)).toEqual({ unit: "hours", count: 24 });
  });
});

describe("X card wire types", () => {
  // The web app's Docker build cannot import from api/, so the types are copied; keep them identical.
  it("match the API's definitions", () => {
    const body = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\n").slice(1).join("\n");
    expect(body("../../types/x-card.ts")).toBe(body("../../../api/types/x-card.ts"));
  });
});

describe("the link preview's account line", () => {
  it("keeps short handles at full size and shrinks long ones to fit one line", () => {
    expect(ownerLineSize("dave")).toBe(66);
    const longest = ownerLineSize("abcdefghijklmno");
    expect(longest).toBeLessThan(66);
    // "@" + 15 letters + "'s" at about 0.55 em each stays inside the 560 px column.
    expect((15 + 3) * 0.55 * longest).toBeLessThanOrEqual(560);
  });
});
