import { describe, expect, it } from "vitest";
import { loadNextConfig } from "./support/next-config";

// Marketing pages and the README link to /android. If the redirect is dropped or
// points somewhere other than a released APK, every download link breaks.
describe("Android download link", () => {
  it("sends /android to the signed APK on a GitHub release, temporarily", async () => {
    const config = await loadNextConfig({});
    const redirect = (await config.redirects!()).find((rule) => rule.source === "/android");
    expect(redirect?.permanent).toBe(false);
    expect(redirect?.destination).toMatch(/^https:\/\/github\.com\/dovidmoishe\/oren-finance\/releases\/download\/[^/]+\/[^/]+\.apk$/);
  });
});
