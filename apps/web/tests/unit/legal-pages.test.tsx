// @vitest-environment jsdom
import type { Metadata } from "next";
import { render, screen } from "@testing-library/react";
import { beforeAll, expect, it, vi } from "vitest";
import type { LegalSection } from "@/components/landing/legal-document";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "@/app/privacy/privacy-content";
import { TERMS_INTRO, TERMS_SECTIONS } from "@/app/terms/terms-content";
import { withSiteName } from "@/lib/seo";

vi.mock("next/image", () => ({ default: () => null }));
// The footer is an async server component; the pages are rendered without it and it gets its own test.
vi.mock("@/components/landing/landing-footer", () => ({ LandingFooter: () => null }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  if (!window.matchMedia) {
    window.matchMedia = (query: string) => ({
      matches: false, media: query, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
    });
  }
});

function allText(intro: string, sections: readonly LegalSection[]) {
  return [intro, ...sections.flatMap((section) => [section.title, ...section.blocks.flat()])].join("\n");
}

const documents = [
  { name: "terms", text: allText(TERMS_INTRO, TERMS_SECTIONS) },
  { name: "privacy", text: allText(PRIVACY_INTRO, PRIVACY_SECTIONS) },
];

it("legal copy keeps the house rules: no em dashes, no live-price claims, no free-trade claims, no data vendors", () => {
  for (const { name, text } of documents) {
    expect(text, name).not.toMatch(/—|\blive (price|quote|data|market)|real-?time|no SOL|for free|free trades|trades are free/i);
    expect(text, name).not.toMatch(/CoinGecko|Bitget|Dune|Drip|Tokens\.xyz|Alchemy|Helius|Tiingo|Yahoo|EDGAR|\bBLS\b|\bBEA\b|Census|Senviok|DB-IP/i);
  }
});

it("facts the repo does not hold stay as visible placeholders", () => {
  expect(documents[0].text).toMatch(/\[COMPANY LEGAL NAME\][\s\S]*\[GOVERNING LAW JURISDICTION\][\s\S]*\[DISPUTE RESOLUTION VENUE\]/);
  expect(documents[1].text).toContain("[PRIVACY CONTACT EMAIL]");
  expect(documents[0].text).toContain("0.5%");
});

it.each([
  { load: () => import("@/app/terms/page"), title: "Terms of Service", path: "/terms" },
  { load: () => import("@/app/privacy/page"), title: "Privacy Policy", path: "/privacy" },
])("$path renders its title, the update date and highlighted placeholders", async ({ load, title, path }) => {
  const page = await load();
  const metadata = page.metadata as Metadata;
  expect(metadata.alternates?.canonical).toBe(path);
  expect(metadata.openGraph).toMatchObject({ title: withSiteName(title), url: path });
  const description = typeof metadata.description === "string" ? metadata.description : "";
  expect(description.length).toBeGreaterThanOrEqual(120);
  expect(description.length).toBeLessThanOrEqual(155);

  const Page = page.default;
  render(<Page />);
  expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  expect(screen.getByText("December 10, 2026")).toBeInTheDocument();
  expect(screen.getAllByText("[COMPANY LEGAL NAME]")[0].tagName).toBe("MARK");
});

it("the footer links to both legal pages", async () => {
  const { LandingFooter } = await vi.importActual<typeof import("@/components/landing/landing-footer")>("@/components/landing/landing-footer");
  render(await LandingFooter());
  expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
});
