// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrategyAccessGate } from "@/components/strategies/strategy-access-gate";
import { renderWithProviders } from "./support/render";

const getStrategyAccess = vi.hoisted(() => vi.fn());
vi.mock("@/services/strategies-api", () => ({ getStrategyAccess }));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ ready: true, authenticated: true, userId: "user-1", getAccessToken: () => Promise.resolve("token"), open: () => {} }),
}));

describe("strategy access gate", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => {
    getStrategyAccess.mockReset();
    vi.unstubAllGlobals();
  });

  it("shows the page to a user strategies are open to", async () => {
    getStrategyAccess.mockResolvedValue({ enabled: true });
    renderWithProviders(<StrategyAccessGate><p>Strategy page</p></StrategyAccessGate>);
    expect(await screen.findByText("Strategy page")).toBeInTheDocument();
  });

  it("tells everyone else strategies are not open yet", async () => {
    getStrategyAccess.mockResolvedValue({ enabled: false });
    renderWithProviders(<StrategyAccessGate><p>Strategy page</p></StrategyAccessGate>);
    expect(await screen.findByText("Strategies aren't open yet")).toBeInTheDocument();
    expect(screen.queryByText("Strategy page")).not.toBeInTheDocument();
  });
});
