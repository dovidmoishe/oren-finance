// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";

/**
 * Startup guards that live in the source and build config rather than in what
 * a page renders, so they read the files directly.
 */
const read = (file: string) => readFileSync(file, "utf8");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("sidebar motion", () => {
  it("shares one framer-motion copy between motion and the app", () => {
    // `motion/react-m` resolves framer-motion through `motion`; LazyMotion comes from the
    // direct dependency. Two versions would split LazyMotion's context from the `m` icons.
    const app = JSON.parse(read("package.json"));
    const require = createRequire(join(process.cwd(), "package.json"));
    const motionPackage = JSON.parse(read(require.resolve("motion/package.json")));
    expect(app.dependencies["framer-motion"]).toBe(motionPackage.dependencies["framer-motion"]);
  });

  it("never loads the full motion/react barrel at runtime, and loads its features lazily", () => {
    for (const file of ["components/shell/navigation-link.tsx", "components/shell/AnimatedIcons/index.tsx", "components/shell/app-shell.tsx", "components/shell/motion-features.ts"]) {
      expect(read(file), `${file} must not load the motion/react barrel at runtime`).not.toMatch(/^import \{[^}]*\} from "motion\/react";/m);
    }
    const shell = read("components/shell/app-shell.tsx");
    expect(shell).toMatch(/<LazyMotion features=\{loadMotionFeatures\}>/);
    expect(shell).toMatch(/import\("\.\/motion-features"\)/);
  });
});

describe("deploys", () => {
  it("use the commit already baked into the web image as the deployment id", async () => {
    vi.stubEnv("NEXT_PUBLIC_COMMIT_SHA", "deploy-sha");
    const { default: config } = await import("@/next.config");
    expect(config.deploymentId).toBe("deploy-sha");
  });
});

describe("the chunk failure notice", () => {
  it("is translated in every language", () => {
    expect(en.common.chunkFailed).toBe("Part of the page failed to load. Reload to try again.");
    for (const locale of ["de", "fr", "id", "pt-BR", "uk", "vi", "zh-CN", "zh-TW"]) {
      const catalog = JSON.parse(read(`i18n/messages/${locale}.json`));
      expect(catalog.common.chunkFailed, locale).not.toBe(en.common.chunkFailed);
    }
  });
});
