// @vitest-environment jsdom
import type { Metadata } from "next";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, expect, it, vi } from "vitest";
import { LANDING_FAQ } from "@/components/landing/landing-faq-data";
import { OREN_MINT, TokenAddress } from "@/app/token/token-address";
import {
  AGENTS_DESCRIPTION,
  AGENTS_TITLE,
  AUTONOMOUS_DESCRIPTION,
  AUTONOMOUS_TITLE,
  DEFAULT_DESCRIPTION,
  HOME_TITLE,
  ROADMAP_DESCRIPTION,
  ROADMAP_TITLE,
  TOKEN_DESCRIPTION,
  TOKEN_TITLE,
  faqJsonLd,
  withSiteName,
} from "@/lib/seo";

vi.mock("next/image", () => ({ default: () => null }));
// The footer is an async server component, which Testing Library cannot render. These tests check page content, not the footer.
vi.mock("@/components/landing/landing-footer", () => ({ LandingFooter: () => null }));

beforeAll(() => {
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("IntersectionObserver", Observer);
  if (typeof window !== "undefined" && !window.matchMedia) {
    window.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return false; },
    });
  }
});

type PageMeta = { title: Metadata["title"]; description?: Metadata["description"]; openGraph?: Metadata["openGraph"]; twitter?: Metadata["twitter"] };

function renderedTitle(title: Metadata["title"]) {
  if (title && typeof title === "object" && "absolute" in title) return title.absolute;
  if (typeof title === "string") return withSiteName(title);
  throw new Error("unexpected title");
}

function text(value: Metadata["description"] | undefined) {
  return typeof value === "string" ? value : "";
}

/** Document title length, and the description length search snippets use. */
function expectSearchLength(title: string, description: string) {
  expect(title.length).toBeLessThanOrEqual(60);
  expect(description.length).toBeGreaterThanOrEqual(120);
  expect(description.length).toBeLessThanOrEqual(155);
  expect(`${title} ${description}`).not.toMatch(/—|trading platform|\blive\b|no SOL|for free/i);
}

it("core pages publish the search titles, and social cards use the same copy", async () => {
  const pages = await Promise.all([
    import("@/app/page"),
    import("@/app/agents/page"),
    import("@/app/autonomous/page"),
    import("@/app/token/page"),
    import("@/app/roadmap/page"),
  ]);
  const expected = [
    { title: HOME_TITLE, absolute: true, description: DEFAULT_DESCRIPTION },
    { title: withSiteName(AGENTS_TITLE), absolute: false, description: AGENTS_DESCRIPTION },
    { title: withSiteName(AUTONOMOUS_TITLE), absolute: false, description: AUTONOMOUS_DESCRIPTION },
    { title: withSiteName(TOKEN_TITLE), absolute: false, description: TOKEN_DESCRIPTION },
    { title: withSiteName(ROADMAP_TITLE), absolute: false, description: ROADMAP_DESCRIPTION },
  ];

  pages.forEach((page, index) => {
    const metadata = page.metadata as PageMeta;
    const want = expected[index];
    const title = renderedTitle(metadata.title);
    const description = text(metadata.description);
    expect(title).toBe(want.title);
    expect(description).toBe(want.description);
    expect(metadata.title && typeof metadata.title === "object" && "absolute" in metadata.title).toBe(want.absolute);
    expectSearchLength(title, description);
    expect(metadata.openGraph).toMatchObject({ title, description });
    expect(metadata.twitter).toMatchObject({ title, description });
  });
});

it("the home FAQ answer does not call Oren a trading platform, and the FAQ structured data matches it", async () => {
  const answer = LANDING_FAQ.find((item) => item.question === "What is Oren Finance?")?.answer ?? "";
  expect(answer).not.toBe("");
  expect(answer).not.toMatch(/trading platform/);

  const faq = faqJsonLd(LANDING_FAQ);
  const entity = faq.mainEntity.find((item) => item.name === "What is Oren Finance?");
  expect(entity?.acceptedAnswer.text).toBe(answer);

  const { LandingFaqCta } = await import("@/components/landing/landing-faq-cta");
  render(<LandingFaqCta />);
  const first = screen.getByRole("button", { name: /What is Oren Finance/ });
  expect(first).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(first);
  expect(screen.getByRole("region", { name: /What is Oren Finance/ })).toHaveTextContent(answer);
  fireEvent.click(screen.getByRole("button", { name: /What can I trade/ }));
  expect(first).toHaveAttribute("aria-expanded", "false");
});

it("the token page shows the official mint and what holding $OREN does", async () => {
  const { default: TokenPage } = await import("@/app/token/page");
  render(<TokenAddress />);
  expect(screen.getByText(OREN_MINT)).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("57vAaMsn…1okNpump");

  render(<TokenPage />);
  expect(screen.getAllByText(OREN_MINT).length).toBeGreaterThan(0);
  const utility = screen.getByText(/^Holding \$OREN will determine access/);
  expect(utility).toHaveTextContent("those benefits are not available yet");
  expect(utility.textContent).not.toMatch(/—|trading platform|\blive prices/i);
});
