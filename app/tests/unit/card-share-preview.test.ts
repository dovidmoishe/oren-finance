// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

const card = {
  id: "abcdefghijkl",
  number: 3,
  username: "dave",
  name: "Dave",
  picks: [{ assetId: "openai", ticker: "OPENAI", name: "OpenAI", posts: 4 }],
  source: "posts",
  postsRead: 30,
  createdAt: "2026-12-01T00:00:00.000Z",
};

async function metadataFor(searchParams: Record<string, string>) {
  vi.stubEnv("NEXT_PUBLIC_OREN_API_URL", "https://api.test/api");
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo) => (String(input).endsWith(`/x-card/${card.id}`) ? Response.json(card) : new Response(null, { status: 404 }))));
  const { generateMetadata } = await import("@/app/card/page");
  return generateMetadata({ searchParams: Promise.resolve(searchParams) });
}

it("previews the shared card on /card?ref=, keeping /card as the page", async () => {
  const metadata = await metadataFor({ ref: card.id });
  expect(metadata.title).toMatch(/Dave's timeline in stocks/);
  expect(JSON.stringify(metadata.openGraph?.images)).toContain(`/card/${card.id}/image`);
  expect(metadata.alternates?.canonical).toMatch(/\/card$/);
});

it("keeps the maker's own preview without a card to credit", async () => {
  const metadata = await metadataFor({ ref: "not-a-card" });
  expect(metadata.title).toMatch(/Your X timeline in stocks/);
});
