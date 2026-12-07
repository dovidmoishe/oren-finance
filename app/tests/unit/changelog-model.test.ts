// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  draftsEnabled, findEntry, formatReleaseDate, formatReleaseMonth, groupByMonth, groupEntries, neighbours,
  paginateEntries, parsePageParam, releaseDays, supportedLink, validateEntries, visibleEntries,
} from "@/content/changelog/model.mjs";

const entry = (overrides: Record<string, unknown> = {}) => ({ slug: "release", date: "2026-10-31", status: "published", title: "Release", summary: "Something shipped.", ...overrides });
const dir = new URL("../../content/changelog/", import.meta.url);
const realEntries = () => validateEntries(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"))));

describe("changelog model", () => {
  it("rejects missing fields, duplicate slugs, invalid dates and malformed content", () => {
    for (const override of [
      { sequence: -1 }, { sequence: 1.5 }, { sequence: "2" }, { sequence: null }, { sequence: Number.MAX_SAFE_INTEGER + 1 },
      { title: " " }, { slug: "../escape" }, { date: "2026-02-30" }, { date: "yesterday" }, { status: "scheduled" },
      { sections: [{ heading: "Coming soon", items: ["No"] }] }, { sections: [{ heading: "Added", items: [] }] },
      { sections: [{ heading: "Added", items: ["Yes"] }, { heading: "Added", items: ["Again"] }] },
      { links: [{ label: "Unsafe", href: "javascript:alert(1)" }] },
      { video: { src: "/videos/a.mp4" } }, { screenshots: [{ src: "/image.png", alt: "", width: 10, height: 10 }] },
      { screenshots: [{ src: "/image.png", alt: "Screen", width: -1, height: 10 }] },
    ]) expect(() => validateEntries([entry(override)]), JSON.stringify(override)).toThrow();
    expect(() => validateEntries([entry(), entry()])).toThrow();
    expect(validateEntries([entry({ date: "2024-02-29" })])).toHaveLength(1);
  });

  it("accepts titled changes alongside plain text and rejects incomplete change objects", () => {
    const sections = [{ heading: "Added", items: ["A small fix.", { title: "A release film", description: "Watch the story." }] }];
    expect(validateEntries([entry({ sections })])[0].sections![0].items).toHaveLength(2);
    for (const item of [{ title: "Missing description" }, { title: "", description: "Text" }, null, 12, ["Nested"]]) {
      expect(() => validateEntries([entry({ sections: [{ heading: "Added", items: [item] }] })])).toThrow();
    }
  });

  it("supports app paths and HTTPS while rejecting executable and ambiguous links", () => {
    for (const href of ["/token", "/changelog#latest", "https://oren.finance/token"]) expect(supportedLink(href)).toBe(true);
    for (const href of ["//evil.test", "/\\evil.test", "javascript:alert(1)", "data:text/html,no", "http://example.com", "https://user:password@example.com", "/a\nb"]) expect(supportedLink(href)).toBe(false);
  });

  it("orders newest first and groups same-day releases in slug order", () => {
    const ordered = visibleEntries(validateEntries([entry({ slug: "z" }), entry({ slug: "older", date: "2026-10-30" }), entry({ slug: "a" })]));
    expect(ordered.map((e) => e.slug)).toEqual(["a", "z", "older"]);
    expect(groupEntries(ordered).map((g) => [g.date, g.entries.length])).toEqual([["2026-10-31", 2], ["2026-10-30", 1]]);
    expect(formatReleaseDate("2026-10-31")).toBe("October 31, 2026");
  });

  it("uses publication sequence within a day before the slug fallback", () => {
    const entries = validateEntries([
      entry({ slug: "a-earlier", sequence: 1 }), entry({ slug: "z-latest", sequence: 2 }),
      entry({ slug: "older-day", date: "2026-10-30", sequence: 99 }), entry({ slug: "legacy" }),
    ]);
    expect(visibleEntries(entries).map((e) => e.slug)).toEqual(["z-latest", "a-earlier", "legacy", "older-day"]);
  });

  it("draft lookup and listing need an explicit development preview; production ignores the flag", () => {
    const entries = validateEntries([entry(), entry({ slug: "secret", status: "draft" })]);
    for (const mode of ["production", "test", undefined]) {
      const preview = draftsEnabled(mode, "1");
      expect(preview).toBe(false);
      expect(visibleEntries(entries, preview).map((e) => e.slug)).toEqual(["release"]);
      expect(findEntry(entries, "secret", preview)).toBeUndefined();
    }
    expect(draftsEnabled("development", "0")).toBe(false);
    expect(draftsEnabled("development", undefined)).toBe(false);
    expect(findEntry(entries, "secret", draftsEnabled("development", "1"))?.status).toBe("draft");
    expect(findEntry(entries, "missing")).toBeUndefined();
  });

  it("paginates the feed and rejects pages that do not exist", () => {
    const entries = visibleEntries(validateEntries(Array.from({ length: 12 }, (_, i) => entry({ slug: `r${i}`, date: `2026-11-${String(i + 1).padStart(2, "0")}` }))));
    const first = paginateEntries(entries, 1, 5)!;
    expect([first.page, first.pageCount, first.total, first.entries.length]).toEqual([1, 3, 12, 5]);
    expect(first.entries[0].slug).toBe("r11");
    expect(paginateEntries(entries, 3, 5)!.entries.map((e) => e.slug)).toEqual(["r1", "r0"]);
    for (const page of [0, 4, -1, 1.5, NaN]) expect(paginateEntries(entries, page, 5)).toBeUndefined();
    expect(paginateEntries([], 1, 5)).toEqual({ page: 1, pageCount: 1, total: 0, entries: [] });
    expect(parsePageParam("2")).toBe(2);
    for (const value of ["0", "02", "2.0", "-1", "two", ""]) expect(parsePageParam(value)).toBeUndefined();
  });

  it("reserves the page slug for feed pagination", () => {
    expect(() => validateEntries([entry({ slug: "page" })])).toThrow(/Reserved/);
  });

  it("groups by month, finds neighbours and lays out release days", () => {
    const entries = visibleEntries(validateEntries([entry({ slug: "a", date: "2026-11-02" }), entry({ slug: "b", date: "2026-10-31" }), entry({ slug: "c", date: "2026-11-02", sequence: 1 })]));
    expect(groupByMonth(entries).map((g) => [g.month, g.entries.length])).toEqual([["2026-11", 2], ["2026-10", 1]]);
    expect(formatReleaseMonth("2026-11")).toBe("November 2026");
    expect(Object.values(neighbours(entries, "a")).map((e) => e?.slug)).toEqual(["c", "b"]);
    expect(Object.values(neighbours(entries, "c")).map((e) => e?.slug)).toEqual([undefined, "a"]);
    expect(releaseDays(entries).map((d) => [d.date, d.entries.length])).toEqual([["2026-10-31", 1], ["2026-11-01", 0], ["2026-11-02", 2]]);
    expect(releaseDays([])).toEqual([]);
  });
});

describe("published changelog content", () => {
  it("lists the latest releases in publication order", () => {
    expect(visibleEntries(realEntries()).slice(0, 7).map(({ slug, date }) => [slug, date])).toEqual([
      ["private-balance", "2026-12-02"],
      ["autonomous-trading-waitlist", "2026-11-29"],
      ["market-calendar", "2026-11-27"],
      ["gas-sponsorship", "2026-11-25"],
      ["grok-bot-mcp", "2026-11-25"],
      ["stock-charts-upgrade", "2026-11-25"],
      ["solana-wallet-login", "2026-11-22"],
    ]);
  });

  it("describes transfers without cash or withdrawal wording", () => {
    const published = findEntry(realEntries(), "transfer-stablecoins-and-stocks")!;
    expect(published.status).toBe("published");
    expect(published.date).toBe("2026-11-03");
    expect(published.title).toBe("Transfer stablecoins and stocks");
    expect(`${published.title} ${published.summary} ${JSON.stringify(published.sections)}`).not.toMatch(/cash|withdraw/i);
  });

  it("keeps the token entry's public link and describes planned holder access", () => {
    const token = findEntry(realEntries(), "introducing-the-oren-token-page")!;
    expect(token.date).toBe("2026-10-31");
    expect(token.video).toBeUndefined();
    expect(JSON.stringify(token.sections)).toMatch(/before activation/);
    expect(JSON.stringify(token)).not.toMatch(/buyback|burn|fee allocation|50%/i);
    expect(token.links![0].href).toBe("/token");
  });

  it("redirects the shared send-cash URL permanently to the transfer slug", async () => {
    const { default: config } = await import("@/next.config");
    const redirects = await config.redirects!();
    expect(redirects).toContainEqual(expect.objectContaining({ source: "/changelog/send-cash-and-stocks", destination: "/changelog/transfer-stablecoins-and-stocks", permanent: true }));
  });
});
