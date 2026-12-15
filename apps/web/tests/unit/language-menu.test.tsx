// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { compile } from "tailwindcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAnchoredPopover } from "@/hooks/use-anchored-popover";
import { LOCALE_MAX_AGE, cookieValue } from "@/i18n/locales";
import { renderWithProviders } from "./support/render";

const calls = vi.hoisted(() => ({
  remembered: [] as string[], persisted: [] as string[], refreshes: 0,
  cookies: [] as Array<[string, string, Record<string, unknown>]>, proto: null as string | null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => { calls.refreshes += 1; } }) }));
vi.mock("@/i18n/locale-sync", () => ({ rememberLocale: (locale: string) => calls.remembered.push(locale) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: (name: string, value: string, options: Record<string, unknown>) => calls.cookies.push([name, value, options]) }),
  headers: async () => ({ get: (name: string) => (name === "x-forwarded-proto" ? calls.proto : null) }),
}));

/** The rect and size the popover reads; jsdom has no layout. */
let frame: FrameRequestCallback | undefined;
let open = true;
let rect = { right: 900, top: 30, bottom: 66 };
beforeEach(() => {
  calls.remembered.length = 0;
  calls.persisted.length = 0;
  calls.refreshes = 0;
  calls.cookies.length = 0;
  open = true;
  rect = { right: 900, top: 30, bottom: 66 };
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => { frame = callback; return 7; }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
  vi.stubGlobal("innerHeight", 900);
  HTMLElement.prototype.hidePopover ??= function hidePopover() {};
});
afterEach(() => vi.unstubAllGlobals());

function Anchored() {
  const { trigger, menu: menuRef, onBeforeToggle, onToggle } = useAnchoredPopover();
  return (
    <>
      <button ref={trigger} type="button">Open</button>
      <div data-testid="popover" popover="auto" onBeforeToggle={onBeforeToggle} onToggle={onToggle} ref={(node) => {
        menuRef.current = node;
        if (!node) return;
        node.matches = () => open;
        node.getBoundingClientRect = () => ({}) as DOMRect;
        Object.defineProperties(node, { offsetWidth: { value: 224 }, offsetHeight: { value: 420 }, scrollHeight: { value: 420 } });
      }} />
    </>
  );
}

function mountAnchored() {
  vi.spyOn(HTMLButtonElement.prototype, "getBoundingClientRect").mockImplementation(() => rect as DOMRect);
  const view = render(<Anchored />);
  return Object.assign(screen.getByTestId("popover"), { unmount: view.unmount });
}

function toggle(element: HTMLElement, newState: "open" | "closed") {
  const event = new Event("toggle");
  Object.assign(event, { newState, oldState: newState === "open" ? "closed" : "open" });
  fireEvent(element, event);
}

describe("header popovers", () => {
  it("follow their trigger when the copilot changes the workspace width", () => {
    open = false;
    const popover = mountAnchored();
    open = true;
    toggle(popover, "open");
    expect(popover.style.left).toBe("676px");
    expect(popover.style.top).toBe("74px");
    rect = { right: 650, top: 30, bottom: 66 };
    frame!(0);
    expect(popover.style.left).toBe("426px");
    rect = { right: 120, top: 30, bottom: 66 };
    frame!(0);
    // A trigger near the left edge keeps the menu in view.
    expect(popover.style.left).toBe("8px");
    toggle(popover, "closed");
    expect(cancelAnimationFrame).toHaveBeenCalledWith(7);
  });

  it("position a menu opened before hydration without another toggle", () => {
    rect = { right: 1200, top: 20, bottom: 60 };
    const popover = mountAnchored();
    expect(popover.style.left).toBe("976px");
    expect(popover.style.top).toBe("68px");
    expect(popover.style.visibility).toBe("visible");
    open = false;
    const requested = vi.mocked(requestAnimationFrame).mock.calls.length;
    frame!(0);
    expect(requestAnimationFrame).toHaveBeenCalledTimes(requested);
    popover.unmount();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(7);
  });
});

describe("locale cookie", () => {
  it("is found when another cookie is joined without a space", () => {
    expect(cookieValue("__Host-oren-preview=session;NEXT_LOCALE=de", "NEXT_LOCALE")).toBe("de");
    expect(cookieValue("NEXT_LOCALE=pt-BR; __Host-oren-preview=session", "NEXT_LOCALE")).toBe("pt-BR");
    expect(cookieValue("__Host-oren-preview=NEXT_LOCALE=en", "NEXT_LOCALE")).toBeUndefined();
  });

  it("is host-only, Lax, and Secure only on https", async () => {
    const { persistLocale } = await import("@/i18n/persist-locale");
    calls.proto = "https";
    await persistLocale("de");
    calls.proto = null;
    await persistLocale("fr");
    calls.proto = "https";
    await persistLocale("nope" as "de");
    expect(calls.cookies).toHaveLength(2);
    expect(calls.cookies[0]).toEqual(["NEXT_LOCALE", "de", { path: "/", maxAge: LOCALE_MAX_AGE, sameSite: "lax", secure: true }]);
    expect(calls.cookies[1][2].secure).toBe(false);
    expect(calls.cookies[1][2].domain).toBeUndefined();
  });
});

describe("language menu", () => {
  beforeEach(() => {
    vi.doMock("@/i18n/persist-locale", () => ({ persistLocale: async (locale: string) => { calls.persisted.push(locale); } }));
  });
  afterEach(() => vi.doUnmock("@/i18n/persist-locale"));

  async function renderMenu() {
    vi.resetModules();
    const { LanguageMenu } = await import("@/components/language/language-menu");
    return renderWithProviders(<LanguageMenu />);
  }
  const row = (name: string) => screen.getByRole("menuitemradio", { name, hidden: true });

  it("commits a language on pointerdown when the click never arrives", async () => {
    await renderMenu();
    const deutsch = row("Deutsch");
    expect(fireEvent.pointerDown(deutsch, { timeStamp: 1000 })).toBe(false);
    expect(calls.remembered).toEqual(["de"]);
    expect(calls.persisted).toEqual(["de"]);
    fireEvent.click(deutsch, { timeStamp: 1008 });
    expect(calls.remembered).toEqual(["de"]);
    await vi.waitFor(() => expect(calls.refreshes).toBe(1));
  });

  it("closes without switching when the current language is chosen", async () => {
    await renderMenu();
    fireEvent.pointerDown(row("English"));
    expect(calls.remembered).toEqual([]);
  });

  it("switches on a plain click", async () => {
    await renderMenu();
    fireEvent.click(row("Français"));
    expect(calls.remembered).toEqual(["fr"]);
  });

  it("puts the animated surface inside the untransformed popover", async () => {
    await renderMenu();
    const menu = screen.getByRole("menu", { hidden: true });
    expect(menu).toHaveClass("oren-account-menu");
    expect(menu.firstElementChild).toHaveClass("oren-account-menu-surface");
  });
});

/**
 * Stylesheet guard: iOS Safari misplaces hit targets inside a transformed
 * popover, so only the inner surface may animate with a transform.
 */
describe("language popover styles", () => {
  it("never transform the popover itself, and keep it hidden until positioned", async () => {
    const entry = resolve(process.cwd(), "app/globals.css");
    const require = createRequire(entry);
    const stylesheet = await compile(readFileSync(entry, "utf8"), {
      base: dirname(entry),
      async loadStylesheet(id: string, base: string) {
        const path = id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : resolve(base, id);
        return { path, base: dirname(path), content: readFileSync(path, "utf8") };
      },
    });
    const css = stylesheet.build([]);
    const popover = css.match(/\.oren-account-menu\s*\{[^}]*\}/g) ?? [];
    const surface = css.match(/\.oren-account-menu-surface\s*\{[^}]*\}/)?.[0];
    expect(popover.length).toBeGreaterThan(0);
    expect(popover.join("\n")).toMatch(/visibility:\s*hidden/);
    expect(popover.join("\n")).not.toMatch(/\b(?:transform|scale|rotate|translate)\s*:/);
    expect(css).not.toMatch(/\.oren-account-menu:popover-open\s*\{[^}]*\b(?:transform|scale|rotate|translate)\s*:/);
    expect(surface ?? "").toMatch(/transform:\s*scale\(/);
  });
});
