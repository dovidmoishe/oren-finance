// @vitest-environment jsdom
import type { Metadata } from "next";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrenAuth } from "@/components/auth/auth-context";
import { MarketCalendarGuideView } from "@/components/seo/market-calendar-guide-view";
import en from "@/i18n/messages/en.json";
import fr from "@/i18n/messages/fr.json";
import { withSiteName } from "@/lib/seo";
import { CALENDAR_DESCRIPTION, CALENDAR_TITLE, isCivilDate, isWallClock } from "@/lib/seo-calendar";
import { getCalendarSeoData, parseClosure, parseRelease, type CalendarSeoData } from "@/lib/seo-calendar-data";
import { renderWithProviders } from "./support/render";

const auth = vi.hoisted(() => ({ current: {} as Partial<OrenAuth> }));
vi.mock("@/components/auth/auth-context", () => ({ useOrenAuth: () => auth.current }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/calendar", useRouter: () => ({ push() {}, refresh() {} }) }));
vi.mock("@/components/calendar/use-market-calendar", () => ({
  useHydrated: () => false,
  useMarketCalendar: () => ({ isLoading: true, retry() {} }),
  useMarketHours: () => ({ isLoading: false, failed: false }),
  useMarketDayRecap: () => ({ isLoading: false, failed: false }),
}));

const { TradingCalendar } = await import("@/components/calendar/trading-calendar");

const API = "https://api.example.test/api";
const INTRO = en.calendar.guide.intro;

const cpi = {
  id: "bls-cpi-2026-12-15",
  family: "macro",
  kind: "cpi",
  title: "Consumer Price Index",
  agency: "Bureau of Labor Statistics",
  agencyId: "bls",
  dateEt: "2026-12-15",
  timeEt: "08:30",
  timeBasis: "published",
  status: "scheduled",
};
const fomc = { ...cpi, id: "frb-fomc-2026-12-16", kind: "fomc_decision", title: "FOMC rate decision", agency: "Federal Reserve Board", agencyId: "frb", dateEt: "2026-12-16", timeEt: "14:00" };
const cancelled = { ...cpi, id: "bls-ppi-2026-12-14", title: "Producer Price Index", dateEt: "2026-12-14", status: "cancelled" };
const attribution = { sources: [{ id: "bls", name: "Bureau of Labor Statistics", url: "https://www.bls.gov" }], notices: ["BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov."] };

const MALFORMED_DATES = ["2026-13-45", "2026-02-30", "soon"];

function respond(url: string, extraEvents: object[] = [], extraClosures: object[] = []) {
  if (url.includes("/calendar/events")) return Response.json({ available: true, events: [fomc, cancelled, cpi, ...extraEvents], attribution });
  if (url.includes("/markets/closures?year=2026")) {
    return Response.json({ closures: [
      { date: "2026-11-26", kind: "full_close", name: "Thanksgiving Day", closeEt: null, provisional: false },
      { date: "2026-12-24", kind: "early_close", name: "Christmas Eve", closeEt: "13:00", provisional: false },
      { date: "2026-12-25", kind: "full_close", name: "Christmas Day", closeEt: null, provisional: false },
      ...extraClosures,
    ] });
  }
  return new Response("year out of range", { status: 400 });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
  vi.stubEnv("OREN_SERVER_API_URL", API);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const empty: CalendarSeoData = { today: "2026-12-10", releases: [], attribution: null, closures: [] };
const stocks = [{ slug: "nvidia", stock: { id: "nvidia", ticker: "NVDA", name: "NVIDIA" } }];

/** Intl may put a narrow no-break space before AM/PM; compare on plain spaces. */
const byText = (expected: string) => (_: string, element: Element | null) =>
  element?.children.length === 0 && element.textContent?.replace(/\s/g, " ") === expected;

function jsonLd() {
  return JSON.parse(document.querySelector("script[type='application/ld+json']")?.textContent ?? "{}") as { "@graph": { "@type": string; itemListElement?: { name: string }[] }[] };
}

describe("the calendar page metadata", () => {
  it("is indexable, canonical at /app/calendar, with search-length copy", async () => {
    const { metadata } = (await import("@/app/app/calendar/page")) as { metadata: Metadata };
    expect(metadata.title).toBe(CALENDAR_TITLE);
    expect(metadata.description).toBe(CALENDAR_DESCRIPTION);
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata).toHaveProperty("alternates.canonical", "/app/calendar");
    expect(metadata.openGraph).toMatchObject({ url: "/app/calendar" });

    const title = withSiteName(CALENDAR_TITLE);
    expect(title.length).toBeLessThanOrEqual(60);
    expect(CALENDAR_DESCRIPTION.length).toBeGreaterThanOrEqual(120);
    expect(CALENDAR_DESCRIPTION.length).toBeLessThanOrEqual(155);
    expect(`${title} ${CALENDAR_DESCRIPTION} ${INTRO}`).not.toMatch(/—|\blive\b|real-time|earnings/i);
    expect(INTRO).toMatch(/Tokenized stocks can trade on Solana while the US cash session is closed\.$/);
  });
});

describe("the calendar's server data", () => {
  it("reads the next 30 days of releases and the closures still ahead", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => respond(String(input)));
    vi.stubGlobal("fetch", fetchMock);
    const data = await getCalendarSeoData();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(`${API}/calendar/events?from=2026-12-10&to=2027-01-09`);
    expect(data.releases.map((event) => event.title)).toEqual(["Consumer Price Index", "FOMC rate decision"]);
    expect(data.closures.map((closure) => closure.name)).toEqual(["Christmas Eve", "Christmas Day"]);
    expect(data.attribution?.sources[0]?.name).toBe("Bureau of Labor Statistics");
  });

  it("keeps only the fields the page prints", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => respond(String(input))));
    const data = await getCalendarSeoData();
    expect(data.releases[0]).toEqual({ id: cpi.id, title: cpi.title, agency: cpi.agency, dateEt: "2026-12-15", timeEt: "08:30", timeBasis: "published" });
    expect(data.closures[0]).toEqual({ date: "2026-12-24", kind: "early_close", name: "Christmas Eve", closeEt: "13:00", provisional: false });
  });

  it("drops rows with dates or clocks that are not real, and the guide still renders", async () => {
    const badEvents = [
      ...MALFORMED_DATES.map((dateEt, index) => ({ ...cpi, id: `bad-${index}`, title: `Bad release ${index}`, dateEt })),
      { ...cpi, id: "bad-clock", title: "Bad clock", timeEt: "8:30am" },
    ];
    const badClosures = [
      ...MALFORMED_DATES.map((date, index) => ({ date, kind: "full_close", name: `Bad closure ${index}`, closeEt: null, provisional: false })),
      { date: "2026-12-31", kind: "early_close", name: "Bad close clock", closeEt: "25:00", provisional: false },
    ];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => respond(String(input), badEvents, badClosures)));

    const data = await getCalendarSeoData();
    expect(data.releases.map((event) => event.title)).toEqual(["Consumer Price Index", "FOMC rate decision"]);
    expect(data.closures.map((closure) => closure.name)).toEqual(["Christmas Eve", "Christmas Day"]);
    expect(() => renderWithProviders(<MarketCalendarGuideView data={data} stocks={stocks} />)).not.toThrow();
    expect(screen.queryByText(/Bad/)).not.toBeInTheDocument();
  });

  it("defaults timeBasis to published and provisional to false", () => {
    expect(parseRelease({ ...cpi, timeBasis: "guess" })?.timeBasis).toBe("published");
    expect(parseRelease({ ...cpi, timeBasis: "customary" })?.timeBasis).toBe("customary");
    expect(parseRelease({ ...cpi, timeEt: undefined })?.timeEt).toBeNull();
    expect(parseClosure({ date: "2026-12-25", kind: "full_close", name: "Christmas Day", closeEt: null })?.provisional).toBe(false);
    expect(parseClosure({ date: "2026-12-25", kind: "closed", name: "Christmas Day", closeEt: null })).toBeUndefined();
  });

  it("accepts only real civil dates and 24-hour clocks", () => {
    for (const date of MALFORMED_DATES) expect(isCivilDate(date)).toBe(false);
    expect(isCivilDate("2028-02-29")).toBe(true);
    expect(isCivilDate("2027-02-29")).toBe(false);
    expect(isWallClock("08:30")).toBe(true);
    expect(isWallClock("24:00")).toBe(false);
    expect(isWallClock("8:30")).toBe(false);
  });

  it("returns empty lists when the API fails, without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network down"); }));
    await expect(getCalendarSeoData()).resolves.toEqual(empty);
  });
});

describe("the calendar guide", () => {
  it("prints the heading, intro, releases, closures and stock links, with matching structured data", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => respond(String(input))));
    renderWithProviders(<MarketCalendarGuideView data={await getCalendarSeoData()} stocks={stocks} />);

    expect(screen.getByRole("heading", { level: 1, name: "US market calendar" })).toBeInTheDocument();
    expect(screen.getByText(INTRO)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Official US releases in the next 30 days" })).toBeInTheDocument();
    expect(screen.getByText("Consumer Price Index")).toBeInTheDocument();
    expect(screen.getByText("Tue, Dec 15, 2026")).toBeInTheDocument();
    expect(screen.getByText(byText("8:30 AM ET"))).toBeInTheDocument();
    expect(screen.getByText(byText("2:00 PM ET"))).toBeInTheDocument();
    expect(screen.queryByText("Producer Price Index")).not.toBeInTheDocument();
    expect(screen.getByText(byText("Early close at 1:00 PM ET"))).toBeInTheDocument();
    expect(screen.getByText("Market closed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Bureau of Labor Statistics" })).toHaveAttribute("href", "https://www.bls.gov");
    expect(screen.getByText(/BLS\.gov cannot vouch/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All tokenized stocks" })).toHaveAttribute("href", "/app/markets");
    expect(screen.getByRole("link", { name: /NVIDIA/ })).toHaveAttribute("href", "/app/stocks/nvidia");

    const graph = jsonLd()["@graph"];
    expect(graph.map((node) => node["@type"])).toEqual(["WebPage", "BreadcrumbList", "ItemList"]);
    expect(graph[2]?.itemListElement?.map((item) => item.name)).toEqual(["Consumer Price Index, Tue, Dec 15, 2026", "FOMC rate decision, Wed, Dec 16, 2026"]);
    expect(JSON.stringify(graph)).not.toContain("\"Event\"");
  });

  it("labels customary times and provisional closures", () => {
    const data: CalendarSeoData = {
      ...empty,
      releases: [{ id: "claims", title: "Jobless claims", agency: "Department of Labor", dateEt: "2026-12-17", timeEt: "08:30", timeBasis: "customary" }],
      closures: [{ date: "2027-11-26", kind: "full_close", name: "Thanksgiving Day", closeEt: null, provisional: true }],
    };
    renderWithProviders(<MarketCalendarGuideView data={data} stocks={[]} />);
    expect(screen.getByText(byText("8:30 AM ET, usual time"))).toBeInTheDocument();
    expect(screen.getByText("Market closed (provisional)")).toBeInTheDocument();
  });

  it("follows the viewer's locale for copy, dates and clocks, and keeps structured data in English", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => respond(String(input))));
    const data = await getCalendarSeoData();
    render(<NextIntlClientProvider locale="fr" messages={fr} timeZone="UTC" onError={() => {}}>
      <MarketCalendarGuideView data={data} stocks={stocks} />
    </NextIntlClientProvider>);

    expect(screen.getByRole("heading", { level: 1, name: fr.calendar.guide.heading })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Publications officielles américaines des 30 prochains jours" })).toBeInTheDocument();
    expect(screen.getByText(new Intl.DateTimeFormat("fr", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date("2026-12-15T12:00:00Z")))).toBeInTheDocument();
    expect(screen.getByText(byText("14:00 ET"))).toBeInTheDocument();
    expect(screen.getByText(byText("Clôture anticipée à 13:00 ET"))).toBeInTheDocument();
    expect(screen.queryByText("US market calendar")).not.toBeInTheDocument();
    expect(jsonLd()["@graph"][2]?.itemListElement?.[0]?.name).toBe("Consumer Price Index, Tue, Dec 15, 2026");
  });

  it("keeps the heading and intro, and drops the lists and ItemList, when nothing was fetched", () => {
    renderWithProviders(<MarketCalendarGuideView data={empty} stocks={[]} />);
    expect(screen.getByRole("heading", { level: 1, name: "US market calendar" })).toBeInTheDocument();
    expect(screen.getByText(INTRO)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(jsonLd()["@graph"].map((node) => node["@type"])).toEqual(["WebPage", "BreadcrumbList"]);
  });

  it("is the only h1 next to the interactive calendar", () => {
    auth.current = { configured: true, ready: false, authenticated: false, busy: false, wallets: [], open: vi.fn() };
    renderWithProviders(<><TradingCalendar /><MarketCalendarGuideView data={empty} stocks={[]} /></>);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});
