// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect } from "vitest";
import { HolderView } from "@/components/stock/stock-holders";
import { renderWithProviders } from "./support/render";

it("shows only shortened wallet labels and switches from recent counts to the full available history", async () => {
  const address = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefgh";
  renderWithProviders(
    <HolderView
      data={{
        available: true,
        symbol: "NVDAx",
        holderCount: 40,
        holderGrowth7dPct: null,
        holderGrowth30dPct: null,
        distribution: null,
        sourceUpdatedAt: null,
        dataQuality: "partial",
        history: [
          { day: "2026-01-01", count: 10 },
          { day: "2026-11-30", count: 25 },
          { day: "2026-12-01", count: 40 },
        ],
        flow: null,
        holders: [{ kind: "unknown", short: "1234…efgh", explorer: "https://solscan.io/account/" + address }],
      }}
    />,
  );
  expect(screen.queryByText("2026-01-01")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Max" }));
  expect(screen.getByText("2026-01-01")).toBeVisible();
  await userEvent.click(screen.getByText("Largest wallets by token balance"));
  expect(screen.getByRole("link", { name: "1234…efgh" })).toHaveAttribute("href", "https://solscan.io/account/" + address);
  expect(document.body.textContent).not.toContain(address);
  expect(document.body.textContent).not.toContain("+0.00%");
});
