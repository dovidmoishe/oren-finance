import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { DayPanel, MarketSources } from "@/components/calendar/day-panel";
import { DayRecap } from "@/components/calendar/day-recap";
import { eventsByDate, marketDays, monthDates } from "@/components/calendar/market-layer";
import { MonthGrid } from "@/components/calendar/month-grid";
import type { MarketDayMove, MarketDayRecap, MarketEventsResponse, TradingCalendarDayResponse, TradingCalendarDaySummary } from "@/types";
import { closures2026, hours, release } from "./support/calendar-fixtures";
import { renderWithProviders } from "./support/render";

// Intl separates the clock from AM/PM with a narrow no-break space.
const text = (element: Element = document.body) => (element.textContent ?? "").replace(/\s/g, " ");

describe("month grid", () => {
  const dates = monthDates("2026-11");
  const summary = { date: "2026-11-10", hasData: true, pnlUsd: 1234, returnPct: 1.2, significantEvents: [] } as unknown as TradingCalendarDaySummary;

  function renderGrid(onSelect = vi.fn()) {
    return renderWithProviders(
      <MonthGrid
        activeDate="2026-11-10"
        dates={dates}
        marketDays={marketDays(dates, closures2026)}
        maxMove={1234}
        onSelect={onSelect}
        portfolioDays={new Map([["2026-11-10", summary]])}
        releases={eventsByDate([release({}), release({ id: "claims", kind: "jobless_claims", dateEt: "2026-11-19", scheduledAt: "2026-11-19T13:30:00.000Z" })])}
        today="2026-11-27"
        todayProgress={0.5}
      />,
    );
  }

  it("draws a session bar per trading day and hatches only the holiday", () => {
    const { container } = renderGrid();
    const widths = [...container.querySelectorAll<HTMLElement>("[style*='width']")].map((bar) => bar.style.width);
    // 20 trading days: 19 full, one 1 p.m. early close; today's progress fills half its bar.
    expect(widths.filter((width) => width === "100%")).toHaveLength(19);
    expect(widths.some((width) => /^53\.8\d*%$/.test(width))).toBe(true);
    expect(widths).toContain("50%");
    expect(container.querySelectorAll("[class*='repeating-linear-gradient(135deg,var(--color-border)_0_1px']")).toHaveLength(1);
  });

  it("labels market movers, colours the P&L and describes each day in full", async () => {
    const onSelect = vi.fn();
    renderGrid(onSelect);
    const day = screen.getByTitle("Tue, Nov 10 · Your P&L +$1,234.00 · Regular hours · CPI inflation");
    expect(within(day).getByText("CPI")).toBeInTheDocument();
    // Weekly claims get a dot, not a label.
    expect(screen.queryByText("Claims")).not.toBeInTheDocument();
    expect(day).toHaveAttribute("aria-pressed", "true");
    expect(within(day).getByText("+$1.2K")).toBeInTheDocument();
    expect(day.innerHTML + day.className).toContain("bg-heat-up-2");
    expect(document.body.innerHTML).not.toContain("heat-up-3");
    expect(screen.getByLabelText("Thu, Nov 26 · Closed for Thanksgiving Day")).toBeInTheDocument();
    for (const legend of ["Your daily P&L", "Market hours", "Early close", "Holiday", "Major release", "Other release"]) {
      expect(text()).toContain(legend);
    }
    await userEvent.click(screen.getByLabelText("Thu, Nov 26 · Closed for Thanksgiving Day"));
    expect(onSelect).toHaveBeenCalledWith("2026-11-26");
  });
});

describe("day panel", () => {
  const base = { showMarket: true } as const;
  const render = (props: Partial<ComponentProps<typeof DayPanel>>) =>
    renderWithProviders(<DayPanel {...(base as ComponentProps<typeof DayPanel>)} {...props} />);

  it("is one timeline of releases and the viewer's trades, with the session strip", () => {
    const { container } = render({
      date: "2026-11-10",
      timeZone: "Europe/London",
      showPortfolio: true,
      hours: hours("2026-11-10"),
      marketDay: { date: "2026-11-10", status: "open", name: null, closeUtc: null, provisional: false },
      releases: [release({})],
      summary: { date: "2026-11-10", hasData: true, pnlUsd: 42.5, returnPct: 1.25, significantEvents: [] } as unknown as TradingCalendarDaySummary,
      day: {
        date: "2026-11-10",
        summary: { significantEvents: [] },
        walletActivity: [],
        contributors: [{ assetId: "nvda", ticker: "NVDA", valueChangeUsd: 30, valueChangePct: 2 }],
        trades: [
          { id: "overnight", type: "stock_purchase", ticker: "MSFT", occurredAt: "2026-11-10T06:00:00.000Z" },
          { id: "t1", type: "stock_purchase", ticker: "NVDA", amountUsd: 200, status: "confirmed", occurredAt: "2026-11-10T15:42:00.000Z" },
        ],
      } as unknown as TradingCalendarDayResponse,
      now: Date.parse("2026-11-10T16:00:00.000Z"),
    });
    const all = text();
    const order = ["Bought MSFT", "CPI inflation", "Bought NVDA"].map((label) => all.indexOf(label));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(all).not.toContain("Market opens");
    expect(all).not.toContain("Market closes");
    for (const label of ["Tuesday, November 10", "Regular hours", "Your P&L", "+$42.50", "+1.25%", "+0.4%", "prev +0.6%", "October 2026 · vs prior month", "$200.00", "You", "Pre-market", "Regular", "After hours", "Your biggest moves", "+$30.00", "8:30 AM"]) {
      expect(all).toContain(label);
    }
    expect(screen.getByTitle("1:30 PM your time")).toBeInTheDocument();
    const source = container.querySelector("a[href='https://www.bls.gov/news.release/cpi.nr0.htm']");
    expect(source).toHaveAttribute("rel", "noopener noreferrer");
    const strip = screen.getByRole("img");
    // Only the trade inside the session gets a marker on the strip.
    expect(strip.parentElement?.querySelectorAll(".absolute.-bottom-1.size-1\\.5") ?? []).toHaveLength(1);
  });

  it("never shows a number for a released figure Oren hasn't stored", () => {
    render({
      date: "2026-11-25",
      timeZone: "America/New_York",
      showPortfolio: false,
      hours: hours("2026-11-25"),
      releases: [release({ kind: "gdp", actual: null, actualText: null, previousText: null, dataSourceUrl: null, dateEt: "2026-11-25" })],
    });
    const all = text();
    expect(all).toContain("Pending");
    expect(all).not.toContain("—");
    expect(all).not.toContain("prev");
    expect(all).not.toContain("your time");
  });

  it("explains on-chain trading on a closed day and draws no session", () => {
    render({
      date: "2026-11-26",
      timeZone: "UTC",
      showPortfolio: false,
      marketDay: { date: "2026-11-26", status: "holiday", name: "Thanksgiving Day", closeUtc: null, provisional: false },
      releases: [],
    });
    expect(text()).toContain("Closed for Thanksgiving Day");
    expect(text()).toContain("still trade on-chain");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(text()).not.toContain("No releases or activity");
  });

  it("offers Ask Oren only with a handler, and a reminder on upcoming releases", async () => {
    const upcoming = {
      date: "2026-12-09",
      timeZone: "America/New_York",
      showPortfolio: false,
      hours: hours("2026-12-09"),
      releases: [release({ id: "fomc", kind: "fomc_decision", status: "scheduled", actualText: null, scheduledAt: "2026-12-09T19:00:00.000Z", dateEt: "2026-12-09" })],
    };
    const first = render(upcoming);
    expect(screen.queryByText("Ask Oren about this day")).not.toBeInTheDocument();
    first.unmount();
    const onAsk = vi.fn();
    render({ ...upcoming, onAsk, reminder: (event) => <button type="button">{`Remind me about ${event.id}`}</button> });
    await userEvent.click(screen.getByRole("button", { name: /Ask Oren about this day/ }));
    expect(onAsk).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remind me about fomc" })).toBeInTheDocument();
  });
});

describe("market sources", () => {
  it("renders agency notices unchanged with every source", () => {
    const notices = [
      "BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.",
      "This product uses the Bureau of Economic Analysis (BEA) Data API but is not endorsed or certified by BEA.",
    ];
    const response = { attribution: { sources: [
      { id: "bls", name: "U.S. Bureau of Labor Statistics", url: "https://www.bls.gov/" },
      { id: "bea", name: "U.S. Bureau of Economic Analysis", url: "https://www.bea.gov/" },
    ], notices } } as unknown as MarketEventsResponse;
    const { unmount } = renderWithProviders(<MarketSources response={response} />);
    for (const notice of notices) expect(text()).toContain(notice);
    expect(text()).toContain("U.S. Bureau of Labor Statistics and U.S. Bureau of Economic Analysis");
    unmount();
    const empty = renderWithProviders(<MarketSources response={{ attribution: { sources: [], notices: [] } } as unknown as MarketEventsResponse} />);
    expect(empty.container).toBeEmptyDOMElement();
  });
});

describe("day recap", () => {
  const move = (ticker: string, changePct: number) =>
    ({ assetId: ticker.toLowerCase(), ticker, name: ticker, close: 100, previousClose: 100, previousDate: "2026-11-24", changePct }) as MarketDayMove;
  const recap = {
    date: "2026-11-25",
    status: "complete",
    indexes: [{ ...move("SPY", -0.29), name: "S&P 500" }, { ...move("QQQ", -0.94), name: "Nasdaq 100" }],
    gainers: [move("MSTR", 4.36)],
    losers: [move("ORCL", -4.8)],
    releases: [],
    headlines: [{ headline: "Stocks slip before the holiday", source: "Yahoo Finance", url: "https://example.com/a", publishedAt: "2026-11-25T21:00:00.000Z", ticker: "SPY" }],
    headlinesAvailable: true,
  } as unknown as MarketDayRecap;
  const renderRecap = (props: ComponentProps<typeof DayRecap>) => renderWithProviders(<DayRecap {...props} />);

  it("shows index moves, movers and that day's headlines", () => {
    renderRecap({ date: "2026-11-25", recap });
    for (const label of ["The market", "Wed, Nov 25", "Indexes", "S&P 500", "-0.29%", "Movers", "Up", "MSTR", "+4.36%", "Down", "ORCL", "-4.80%", "Headlines", "Yahoo Finance · 4:00 PM ET"]) {
      expect(text()).toContain(label);
    }
    const link = screen.getByRole("link", { name: /Stocks slip before the holiday/ });
    expect(link).toHaveAttribute("href", "https://example.com/a");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it.each([
    [{ status: "closed" }, "On-chain while closed"],
    [{ status: "in_progress" }, "The market so far"],
  ])("labels a %o day", (extra, label) => {
    renderRecap({ date: "2026-11-25", recap: { ...recap, ...extra } as MarketDayRecap });
    expect(text()).toContain(label);
  });

  it("shows nothing for an upcoming, empty or stale recap, and says when it failed", () => {
    for (const props of [
      { date: "2026-11-25", recap: { ...recap, status: "upcoming" } as MarketDayRecap },
      { date: "2026-11-25", recap: { ...recap, indexes: [], gainers: [], losers: [], headlines: [] } as MarketDayRecap },
      { date: "2026-11-26", recap },
    ]) {
      const view = renderRecap(props);
      expect(view.container).toBeEmptyDOMElement();
      view.unmount();
    }
    renderRecap({ date: "2026-11-25", failed: true });
    expect(text()).toContain("Market recap unavailable.");
  });
});
