// @vitest-environment jsdom
import { act, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHookWithProviders } from "./support/render";

const services = vi.hoisted(() => ({
  getUsMarketClosures: vi.fn(),
  getMarketEvents: vi.fn(),
  getUsMarketSession: vi.fn(),
  getUsMarketHours: vi.fn(),
  getMarketDayRecap: vi.fn(),
}));
vi.mock("@/services/market-calendar-service", () => services);

const { useMarketCalendar, useMarketHours } = await import("@/components/calendar/use-market-calendar");

beforeEach(() => {
  for (const mock of Object.values(services)) mock.mockReset();
  services.getUsMarketSession.mockResolvedValue({ isOpen: true });
});

describe("market calendar", () => {
  it("shows closures even when releases fail, and a retry reloads both", async () => {
    services.getUsMarketClosures.mockResolvedValue({ closures: [] });
    services.getMarketEvents.mockRejectedValueOnce(new Error("events down")).mockResolvedValue({ events: [], available: true });
    const { result } = renderHookWithProviders(() => useMarketCalendar("2026-12", "2026-12-07"));
    await waitFor(() => expect(result.current.error).toBe("events down"));
    expect(result.current.closures).toEqual({ closures: [] });
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.error).toBeUndefined());
    expect(result.current.events).toEqual({ events: [], available: true });
  });

  it("reads nothing while disabled", () => {
    const { result } = renderHookWithProviders(() => useMarketCalendar("2026-12", undefined, false));
    expect(result.current.isLoading).toBe(false);
    expect(services.getUsMarketClosures).not.toHaveBeenCalled();
    expect(services.getUsMarketSession).not.toHaveBeenCalled();
  });

  it("reports a day whose hours failed", async () => {
    services.getUsMarketHours.mockRejectedValue(new Error("down"));
    const { result } = renderHookWithProviders(() => useMarketHours("2026-12-07"));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.hours).toBeUndefined();
  });
});
