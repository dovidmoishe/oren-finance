// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "./support/render";

const api = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/services/api-client", () => api);
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ userId: "did:privy:user", getAccessToken: async () => "token" }),
}));

const { WeeklyRewards } = await import("@/components/portfolio/weekly-rewards");
const { parseWeeklyRewards } = await import("@/services/rewards-service");

const award = {
  id: "award-1",
  ticker: "NVDAx",
  deadline: "2026-12-14T00:00:00.000Z",
  status: "available",
  signature: null,
  amount: null,
};
const summary = (awards: object[]) => ({
  enabled: true,
  current: { volume: "72.5", trades: 3, endsAt: "2026-12-14T00:00:00.000Z" },
  awards,
});

beforeEach(() => {
  api.apiRequest.mockReset();
});

describe("weekly stock bonus", () => {
  it("renders nothing while rewards are off", async () => {
    api.apiRequest.mockResolvedValue({ enabled: false });
    const { container } = renderWithProviders(<WeeklyRewards />);
    await waitFor(() => expect(api.apiRequest).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("shows progress and claims an award once", async () => {
    const user = userEvent.setup();
    let status = "available";
    api.apiRequest.mockImplementation(async (path: string) => {
      if (!path.endsWith("/claim")) return summary([{ ...award, status }]);
      status = "pending";
      return { id: "award-1", status };
    });
    renderWithProviders(<WeeklyRewards />);
    expect(await screen.findByText("$72.50 traded · 3 trades")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Claim bonus" }));
    expect(await screen.findByText("Payout pending")).toBeInTheDocument();
    expect(api.apiRequest).toHaveBeenCalledWith("rewards/weekly/award-1/claim", expect.objectContaining({ method: "POST" }));
    expect(api.apiRequest.mock.calls.filter(([path]) => String(path).endsWith("/claim"))).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Claim bonus" })).not.toBeInTheDocument();
  });

  it("shows the paid amount and its receipt", async () => {
    api.apiRequest.mockResolvedValue(summary([{ ...award, status: "paid", signature: "sig", amount: "0.0251" }]));
    renderWithProviders(<WeeklyRewards />);
    expect(await screen.findByText("Paid · 0.0251 NVDAx")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View receipt/ })).toHaveAttribute("href", "https://explorer.solana.com/tx/sig");
  });

  it("offers a retry when the claim fails", async () => {
    const user = userEvent.setup();
    api.apiRequest.mockImplementation(async (path: string) => {
      if (path.endsWith("/claim")) throw new Error("Claim period has ended");
      return summary([award]);
    });
    renderWithProviders(<WeeklyRewards />);
    await user.click(await screen.findByRole("button", { name: "Claim bonus" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t refresh your reward.");
  });

  it("rejects a malformed response instead of trusting it", () => {
    expect(() => parseWeeklyRewards({ enabled: true, awards: [{ id: "a", status: "free" }] })).toThrow();
  });
});
