// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { compile } from "tailwindcss";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_CHANGE_EVENT, THEME_STORAGE_KEY, themeBootScript } from "@/components/theme/theme-script";
import { setThemePreference } from "@/components/theme/theme";

/** A minimal browser for the inline boot script: the page head runs it before React. */
function browser(storage: Pick<Storage, "getItem"> & Partial<Storage>, onThemeChange?: () => void) {
  const documentElement = { dataset: {} as Record<string, string> };
  const window = new EventTarget();
  if (onThemeChange) window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
  const media = Object.assign(new EventTarget(), { matches: true });
  const environment = { document: { documentElement }, window, matchMedia: () => media, localStorage: storage, Event };
  runInNewContext(themeBootScript, environment);
  return { ...environment, documentElement, media };
}

const storageEvent = (key: string | null) => Object.assign(new Event("storage"), { key });

afterEach(() => vi.unstubAllGlobals());

describe("theme", () => {
  it("persists explicit choices and resumes following the system without storage", () => {
    let saved: string | null = null;
    let blocked = false;
    const page = browser({
      getItem: () => saved,
      setItem(key, value) { expect(key).toBe(THEME_STORAGE_KEY); if (blocked) throw new Error("blocked"); saved = value; },
      removeItem(key) { expect(key).toBe(THEME_STORAGE_KEY); saved = null; },
    });
    for (const [name, value] of Object.entries({ document: page.document, window: page.window, matchMedia: page.matchMedia, localStorage: page.localStorage })) vi.stubGlobal(name, value);

    setThemePreference("light");
    expect(saved).toBe("light");
    expect(page.documentElement.dataset.theme).toBe("light");
    page.media.dispatchEvent(new Event("change"));
    expect(page.documentElement.dataset.theme).toBe("light");

    setThemePreference("system");
    expect(saved).toBeNull();
    expect(page.documentElement.dataset.theme).toBe("dark");
    page.media.matches = false;
    page.media.dispatchEvent(new Event("change"));
    expect(page.documentElement.dataset.theme).toBe("light");

    blocked = true;
    setThemePreference("dark");
    expect(page.documentElement.dataset.theme).toBe("dark");
  });

  it("applies saved and system themes on boot and syncs other tabs", () => {
    let stored: string | null = "light";
    let updates = 0;
    const page = browser({ getItem: () => stored }, () => updates++);
    expect(page.documentElement.dataset).toEqual({ themePreference: "light", theme: "light" });
    expect(updates).toBe(1);
    // An explicit choice ignores the OS switching.
    page.media.dispatchEvent(new Event("change"));
    expect(updates).toBe(1);

    stored = null;
    page.window.dispatchEvent(storageEvent(THEME_STORAGE_KEY));
    expect(page.documentElement.dataset).toEqual({ themePreference: "system", theme: "dark" });
    page.media.matches = false;
    page.media.dispatchEvent(new Event("change"));
    expect(page.documentElement.dataset.theme).toBe("light");

    stored = "dark";
    page.window.dispatchEvent(storageEvent("unrelated"));
    expect(page.documentElement.dataset.theme).toBe("light");
    page.window.dispatchEvent(storageEvent(THEME_STORAGE_KEY));
    expect(page.documentElement.dataset).toEqual({ themePreference: "dark", theme: "dark" });
    stored = null;
    page.window.dispatchEvent(storageEvent(null));
    expect(page.documentElement.dataset).toEqual({ themePreference: "system", theme: "light" });
  });

  it("follows the OS on boot when browser storage is unavailable", () => {
    const page = browser({ getItem() { throw new Error("Storage unavailable"); } });
    expect(page.documentElement.dataset).toEqual({ themePreference: "system", theme: "dark" });
  });

  // Source guard: the theme's colours live in CSS, so this compiles the real stylesheet.
  it("compiles product-scoped semantic colours and opacity modifiers with Tailwind", async () => {
    const require = createRequire(import.meta.url);
    const entry = fileURLToPath(new URL("../../app/globals.css", import.meta.url));
    const stylesheet = await compile(readFileSync(entry, "utf8"), {
      base: dirname(entry),
      async loadStylesheet(id: string, base: string) {
        const path = id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : resolve(base, id);
        return { path, base: dirname(path), content: readFileSync(path, "utf8") };
      },
    });
    const css = stylesheet.build(["bg-primary", "text-primary-foreground", "bg-warning-surface/80", "text-error"]);
    expect(css).toMatch(/:root\[data-theme="dark"\]:has\(\[data-oren-product\]\)\s*\{[^}]*color-scheme:\s*dark/);
    expect(css).toMatch(/\.bg-primary\s*\{[^}]*background-color:\s*var\(--primary\)/);
    expect(css).toMatch(/\.text-primary-foreground\s*\{[^}]*color:\s*var\(--primary-foreground\)/);
    expect(css).toMatch(/color-mix\(in oklab, var\(--warning-surface\) 80%, transparent\)/);
    expect(css).toMatch(/\.text-error\s*\{[^}]*color:\s*var\(--error\)/);
  });
});
