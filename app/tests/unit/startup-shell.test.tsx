import { readFileSync } from "node:fs";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/i18n/locales";
import en from "@/i18n/messages/en.json";
import { rootMessages } from "@/i18n/root-messages";

/** What the root layout renders outside the app: the cookie notice and the language sync. */
const page = vi.hoisted(() => ({ pathname: "/", locale: "en", refreshes: [] as string[] }));
const consent = vi.hoisted(() => ({ choices: [] as string[], opened: 0 }));

vi.mock("next/navigation", () => ({
  usePathname: () => page.pathname,
  useRouter: () => ({ refresh: () => page.refreshes.push(page.pathname) }),
}));
vi.mock("@/lib/consent", () => ({
  CONSENT_OPEN_EVENT: "oren-consent-open",
  setConsent: (choice: string) => consent.choices.push(choice),
  openConsentSettings: () => { consent.opened += 1; },
}));

const storage = window.localStorage;

function withRootMessages(ui: React.ReactNode, locale: Locale = "en", messages: object = rootMessages) {
  return <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">{ui}</NextIntlClientProvider>;
}

beforeEach(() => {
  consent.choices = [];
  consent.opened = 0;
  page.refreshes = [];
  storage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the cookie notice", () => {
  it("is server-rendered hidden until the head script marks the page pending", async () => {
    const { CookieConsent } = await import("@/components/consent/cookie-consent");
    const html = renderToStaticMarkup(withRootMessages(<CookieConsent />));
    const host = document.createElement("div");
    host.innerHTML = html;
    const notice = host.querySelector("section")!;
    expect(notice.getAttribute("aria-label")).toBe(en.cookies.label);
    expect(notice.className.split(" ")).toEqual(expect.arrayContaining(["fixed", "hidden", "[html[data-consent=pending]_&]:flex"]));
    expect(notice.textContent).toContain(en.cookies.body);
  });

  it("offers refusal and acceptance as equal, one-tap choices", async () => {
    const user = userEvent.setup();
    const { CookieConsent } = await import("@/components/consent/cookie-consent");
    render(withRootMessages(<CookieConsent />));
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([en.cookies.reject, en.cookies.accept]);
    expect(buttons[0].className).toBe(buttons[1].className);
    await user.click(screen.getByRole("button", { name: en.cookies.reject }));
    await user.click(screen.getByRole("button", { name: en.cookies.accept }));
    expect(consent.choices).toEqual(["denied", "granted"]);
  });

  it("centers over the content in the app, where the sidebar keeps Settings bottom-left", async () => {
    const { CookieConsent } = await import("@/components/consent/cookie-consent");
    const { container, rerender } = render(withRootMessages(<CookieConsent />));
    expect(container.querySelector("section")!.className).not.toContain("lg:start-1/2");
    rerender(withRootMessages(<CookieConsent placement="app" />));
    expect(container.querySelector("section")!.className).toContain("lg:start-1/2 lg:-translate-x-1/2");
  });

  it("shows on marketing pages, and the settings button reopens the choice", async () => {
    const user = userEvent.setup();
    const { CookieConsentGate, CookieSettingsButton } = await import("@/components/consent/cookie-consent");
    page.pathname = "/";
    render(withRootMessages(<><CookieConsentGate /><CookieSettingsButton>Cookie settings</CookieSettingsButton></>));
    expect(screen.getByRole("region", { name: en.cookies.label })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cookie settings" }));
    expect(consent.opened).toBe(1);
  });

  it("leaves the app's own notice to the app", async () => {
    const { CookieConsentGate } = await import("@/components/consent/cookie-consent");
    page.pathname = "/app";
    render(withRootMessages(<CookieConsentGate />));
    expect(screen.queryByRole("region", { name: en.cookies.label })).not.toBeInTheDocument();
  });
});

describe("the root layout's messages", () => {
  it("ship only the text rendered outside the app", () => {
    expect(rootMessages.common.chunkFailed).toBe(en.common.chunkFailed);
    expect(rootMessages.auth.reload).toBe(en.auth.reload);
    expect(rootMessages.cookies).toEqual(en.cookies);
    expect(JSON.stringify(rootMessages).length).toBeLessThan(2_000);
    expect(JSON.stringify(en).length).toBeGreaterThan(40_000);
  });

  it("cover every key the root-level components render", async () => {
    vi.stubEnv("NEXT_PUBLIC_COMMIT_SHA", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { CookieConsent } = await import("@/components/consent/cookie-consent");
    const { ChunkLoadRecovery } = await import("@/components/chunk-load-recovery");
    const missing: string[] = [];
    render(
      <NextIntlClientProvider locale="en" messages={rootMessages} timeZone="UTC" onError={(error) => missing.push(error.message)}>
        <CookieConsent />
        <ChunkLoadRecovery />
      </NextIntlClientProvider>,
    );
    // A chunk failure after this deploy already reloaded once shows the banner.
    window.sessionStorage.setItem("oren.chunk-reload", "local");
    const error = new Error("Loading chunk 884 failed.");
    error.name = "ChunkLoadError";
    act(() => {
      window.dispatchEvent(new ErrorEvent("error", { error, message: error.message }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(en.common.chunkFailed);
    expect(screen.getByRole("button", { name: en.auth.reload })).toBeInTheDocument();
    expect(missing).toEqual([]);
  });

  it("are the only catalog the root layout loads", () => {
    const layout = readFileSync("app/layout.tsx", "utf8");
    expect(layout).toMatch(/messages=\{rootMessages\}/);
    expect(layout).not.toMatch(/messages\/en\.json/);
  });
});

describe("locale sync", () => {
  const cookies: string[] = [];

  /** A fresh page with the given cookies and saved storage, in Berlin. */
  async function syncLocale({ force, pathname, locale = "en", cookie = "", local = {} }: { force: boolean; pathname: string; locale?: Locale; cookie?: string; local?: Record<string, string> }) {
    vi.resetModules();
    page.pathname = pathname;
    cookies.length = 0;
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => cookie,
      set: (value: string) => void cookies.push(value),
    });
    for (const [key, value] of Object.entries(local)) storage.setItem(key, value);
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "Europe/Berlin" } as Intl.ResolvedDateTimeFormatOptions);
    const { LocaleSync } = await import("@/i18n/locale-sync");
    render(withRootMessages(<LocaleSync force={force} />, locale, {}));
  }

  afterEach(() => {
    delete (document as { cookie?: string }).cookie;
  });

  it("saves cookies on marketing pages without refreshing; the app still refreshes", async () => {
    await syncLocale({ force: false, pathname: "/" });
    expect(page.refreshes).toEqual([]);
    expect(cookies.some((value) => value.startsWith("NEXT_TIMEZONE=Europe%2FBerlin;"))).toBe(true);
    await syncLocale({ force: true, pathname: "/app" });
    expect(page.refreshes).toEqual(["/app"]);
  });

  it("keeps a browser's own language when it never chose one, whatever else Oren saved", async () => {
    // A German browser's second visit, after the agent panel saved its state.
    await syncLocale({
      force: true, pathname: "/app", locale: "de", cookie: "NEXT_TIMEZONE=Europe%2FBerlin",
      local: { "oren-agent-panel-v1": "{}", "oren.growth.v1": "{}", "oren-theme": "dark", "oren.active-wallet.v1": "{}" },
    });
    expect(cookies.some((value) => value.startsWith("NEXT_LOCALE="))).toBe(false);
    expect(storage.getItem("oren-locale")).toBeNull();
    expect(page.refreshes).toEqual([]);
  });

  it("restores the missing cookie of a saved language choice", async () => {
    await syncLocale({ force: true, pathname: "/app", locale: "de", cookie: "NEXT_TIMEZONE=Europe%2FBerlin", local: { "oren-locale": "fr" } });
    expect(cookies.some((value) => value.startsWith("NEXT_LOCALE=fr;"))).toBe(true);
    expect(page.refreshes).toEqual(["/app"]);
  });
});
