import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadNextConfig } from "./support/next-config";

async function apiClient(apiUrl: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_OREN_API_URL", apiUrl);
  vi.stubGlobal("window", { location: { origin: "https://pr-42.preview.example.com" } });
  return import("@/services/api-client");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("preview API URLs", () => {
  it("stay on the preview origin and keep the API prefix and query", async () => {
    const { buildApiUrl } = await apiClient("/api");
    expect(buildApiUrl("/stocks/search", { query: "A & B", page: 2 }).href).toBe("https://pr-42.preview.example.com/api/stocks/search?query=A+%26+B&page=2");
  });

  it("resolves the private worker API without a window", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_OREN_API_URL", "/api");
    vi.stubGlobal("location", { origin: "https://preview.example.com" });
    const { buildApiUrl } = await import("@/services/api-client");
    expect(buildApiUrl("").href).toBe("https://preview.example.com/api/");
  });

  it("leave absolute production API origins unchanged", async () => {
    const { buildApiUrl } = await apiClient("https://api.oren.finance/api");
    expect(buildApiUrl("/stocks").href).toBe("https://api.oren.finance/api/stocks");
  });
});

const manifestRewrite = { source: "/manifest.json", destination: "/manifest.webmanifest" };

describe("development API proxy", () => {
  it("proxies API requests through the same origin when asked", async () => {
    const config = await loadNextConfig({ NODE_ENV: "development", OREN_DEV_API_PROXY_URL: "https://api.example.test/api/" });
    expect(await config.rewrites!()).toEqual([manifestRewrite, { source: "/api/:path*", destination: "https://api.example.test/api/:path*" }]);
  });

  it("needs an explicit development setting and is off in production", async () => {
    for (const env of [{ NODE_ENV: "development" }, { NODE_ENV: "production", OREN_DEV_API_PROXY_URL: "https://api.example.test/api" }]) {
      expect(await (await loadNextConfig(env)).rewrites!()).toEqual([manifestRewrite]);
    }
  });
});

it("keeps the app and API copies of the public capability contract identical", () => {
  // The app and API build in separate Docker contexts, so each holds a copy.
  const app = readFileSync(new URL("../../types/environment.ts", import.meta.url), "utf8");
  const api = readFileSync(new URL("../../../api/types/environment.ts", import.meta.url), "utf8");
  expect(app).toBe(api);
});
