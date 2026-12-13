import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/bench/[file]/route";
import Page, { generateMetadata } from "@/app/bench/page";
import { evidence } from "@/app/bench/evidence";

vi.mock("@/lib/seo-catalog", () => ({ serverApiBase: () => "https://test.invalid/api" }));
afterEach(() => {
  vi.unstubAllGlobals();
});

const download = (file: string) =>
  GET(new Request("https://test.invalid/bench/" + file), { params: Promise.resolve({ file }) });

it("hides the page, metadata and every download if publication is off, unavailable or ambiguous", async () => {
  for (const response of [
    () => Response.json({ published: false }),
    () => Response.json({ enabled: true }),
    () => Response.json({ published: true }, { status: 404 }),
    () => Promise.reject(new Error("offline")),
  ]) {
    vi.stubGlobal("fetch", response);
    await expect(Page()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
    expect(await generateMetadata()).toEqual({});
    for (const key of Object.keys(evidence)) {
      const result = await download(key + ".json");
      expect(result.status).toBe(404);
      expect(await result.text()).toBe("");
    }
  }
});

it("serves only named reports while published and closes again after withdrawal", async () => {
  let published = true;
  vi.stubGlobal("fetch", () => Response.json({ published }));
  const report = await download("season.json");
  expect(await report.json()).toEqual(evidence.season);
  expect(report.headers.get("cache-control")).toContain("no-store");
  expect((await download("raw.json")).status).toBe(404);
  published = false;
  expect((await download("season.json")).status).toBe(404);
});
