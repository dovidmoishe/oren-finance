import { render } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatCurrency, formatDate, formatRelativeTime } from "@/components/ui/utils";
import { useI18n } from "@/i18n/i18n";
import type { MessageKey } from "@/i18n/keys";
import * as locales from "@/i18n/locales";
import de from "@/i18n/messages/de.json";
import en from "@/i18n/messages/en.json";

const request = vi.hoisted(() => ({ cookies: new Map<string, string>(), acceptLanguage: null as string | null, reads: 0 }));
vi.mock("next/headers", () => ({
  cookies: async () => { request.reads++; return { get: (name: string) => (request.cookies.has(name) ? { value: request.cookies.get(name) } : undefined) }; },
  headers: async () => { request.reads++; return { get: (name: string) => (name === "accept-language" ? request.acceptLanguage : null) }; },
}));
vi.mock("@/components/consent/cookie-consent", () => ({ CookieConsent: () => null }));
vi.mock("@/i18n/locale-sync", () => ({ LocaleSync: () => null }));
// The real helper refuses to run outside a React Server Components build; it only wraps the loader.
vi.mock("next-intl/server", () => ({ getRequestConfig: <T,>(load: T) => load }));

beforeEach(() => {
  request.cookies.clear();
  request.acceptLanguage = null;
  request.reads = 0;
});

function Probe({ code }: { code: MessageKey }) {
  const { t } = useI18n();
  return <p>{t(code)}</p>;
}

describe("locale resolution", () => {
  it("prefers the NEXT_LOCALE cookie over Accept-Language", () => {
    expect(locales.resolveLocale("de", "en-US,en;q=0.9")).toBe("de");
    expect(locales.resolveLocale("pt-BR", "fr-CA,fr;q=0.8")).toBe("pt-BR");
    expect(locales.LOCALE_COOKIE).toBe("NEXT_LOCALE");
  });

  it("falls through an invalid cookie to Accept-Language and then English", () => {
    expect(locales.resolveLocale("en-US", "fr-CA,fr;q=0.8,en;q=0.5")).toBe("fr");
    expect(locales.resolveLocale("nope", "zh-Hans,en;q=0.5")).toBe("zh-CN");
    expect(locales.resolveLocale(undefined, "zh-Hant-TW,zh;q=0.8")).toBe("zh-TW");
    expect(locales.resolveLocale(undefined, "pt-PT,pt;q=0.9")).toBe("pt-BR");
    expect(locales.resolveLocale(undefined, "de-AT,de;q=0.8")).toBe("de");
    expect(locales.resolveLocale(undefined, "xx,yy;q=0.5")).toBe("en");
    expect(locales.resolveLocale(undefined, "fr;q=0.1,uk;q=0.9")).toBe("uk");
    expect(locales.resolveLocale(undefined, null)).toBe("en");
  });

  it("reads the locale cookie only on /app, /connect and /settings", () => {
    // The launch-time "returning browser means English" check is gone: it also
    // pinned every new non-English visitor once the app saved any setting.
    expect("hasOtherOrenStorage" in locales).toBe(false);
    for (const path of ["/app", "/app/markets", "/connect/mcp", "/settings/mcp"]) expect(locales.isPersonalizedPath(path)).toBe(true);
    for (const path of ["/", "/changelog", "/agents"]) expect(locales.isPersonalizedPath(path)).toBe(false);
    expect(locales.isPersonalizedPath("/card")).toBe(true);
    // A shared card renders its own PersonalizedIntl, so the root's banner and sync stay out.
    expect(locales.isPersonalizedPath("/card/abcdefghijkl")).toBe(true);
    expect(locales.isPersonalizedPath("/card/abcdefghijkl/image")).toBe(false);
  });
});

describe("personalized pages", () => {
  it("render in the cookie locale", async () => {
    request.cookies.set("NEXT_LOCALE", "de");
    request.acceptLanguage = "en";
    const { PersonalizedIntl } = await import("@/i18n/personalized-intl");
    const { container } = render(await PersonalizedIntl({ children: <Probe code="language.title" /> }));
    expect(container.querySelector("p")).toHaveTextContent("Sprache");
  });

  it("fall back to Accept-Language without a cookie", async () => {
    request.acceptLanguage = "de-AT,de;q=0.8";
    const { PersonalizedIntl } = await import("@/i18n/personalized-intl");
    const { container } = render(await PersonalizedIntl({ children: <Probe code="language.title" /> }));
    expect(container.querySelector("p")).toHaveTextContent("Sprache");
  });

  it("public pages stay English and never read request cookies or headers", async () => {
    request.cookies.set("NEXT_LOCALE", "de");
    const { default: getConfig } = await import("@/i18n/request");
    // The mocked getRequestConfig returns the loader itself; its declared type is next-intl's opaque wrapper.
    const load = getConfig as unknown as (params: { requestLocale: Promise<string | undefined> }) => Promise<{ locale: string }>;
    const config = await load({ requestLocale: Promise.resolve(undefined) });
    expect(config.locale).toBe("en");
    expect(request.reads).toBe(0);
  });
});

describe("catalog rendering", () => {
  it("renders stored error keys again after the catalog changes", () => {
    const key = "transfer.recoveryFailed";
    const english = createTranslator({ locale: "en", messages: en })(key);
    const german = createTranslator({ locale: "de", messages: de })(key);
    expect(english).toMatch(/Unable to check previous transfers/);
    expect(german).not.toBe(english);
    const { container, rerender } = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><Probe code={key} /></NextIntlClientProvider>);
    expect(container).toHaveTextContent(english);
    rerender(<NextIntlClientProvider locale="de" messages={de} timeZone="UTC"><Probe code={key} /></NextIntlClientProvider>);
    expect(container).toHaveTextContent(german);
  });

  it("formats dates, currency and relative time in the active locale", () => {
    expect(formatDate("2026-03-15", "en")).toMatch(/Mar/);
    expect(formatDate("2026-03-15", "de")).toMatch(/Mär/);
    expect(formatDate("2026-03-15", "en")).not.toBe(formatDate("2026-03-15", "de"));
    expect(formatDate("2026-12-09", "en-US", "UTC", "Not updated", { month: "long" })).toBe("December 9, 2026");
    expect(formatDate("2026-11-30", "en-US")).toBe("Nov 30, 2026");
    expect(formatCurrency(1234.5, "en")).toMatch(/\$1,234\.50/);
    expect(formatCurrency(1234.5, "de")).toMatch(/1\.234,50/);
    const past = new Date(Date.now() - 3 * 86_400_000).toISOString();
    expect(formatRelativeTime(past, "en", { justNow: "just now", unknown: "Unknown" })).toMatch(/day|ago/);
    expect(formatRelativeTime(past, "de", { justNow: "gerade eben", unknown: "Unbekannt" })).toMatch(/Tag/);
  });

  it("keeps the English meaning of trading copy", () => {
    const t = createTranslator({ locale: "en", messages: en });
    expect(t("transfer.confirm")).toBe("Confirm transfer");
    expect(t("transfer.confirmCheck")).toMatch(/cannot be reversed/);
    expect(t("ticket.buy")).toBe("Buy");
    expect(t("ticket.sell")).toBe("Sell");
    expect(t("review.confirmBuy")).toBe("Confirm buy");
    expect(t("review.priceMoved")).toBe("Price moved");
    expect(t("grant.removalRetry")).toMatch(/signer removal/);
    expect(t("grant.understand")).toMatch(/signer will be removed/);
  });
});
