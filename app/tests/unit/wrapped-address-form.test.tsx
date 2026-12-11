// @vitest-environment jsdom
import { Keypair } from "@solana/web3.js";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WrappedAddressForm } from "@/components/wrapped/wrapped-address-form";
import { renderWithProviders } from "./support/render";

const LIMIT = "You've looked up enough wallets for now. You can open one you've already viewed, and another opens up as time passes.";

describe("WrappedAddressForm", () => {
  it("keeps an invalid address local and submits a real one", async () => {
    const onLookup = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<WrappedAddressForm onLookup={onLookup} />);

    const field = screen.getByLabelText("Paste your Solana wallet address");
    expect(field).toHaveAttribute("placeholder", "Paste your Solana wallet address");
    expect(screen.getByText("A few addresses a day from this network. Opening one again doesn't use another.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Connect wallet" })).toBeNull();

    await user.type(field, "not-a-wallet");
    await user.click(screen.getByRole("button", { name: "View Wrapped" }));
    expect(screen.getByRole("alert")).toHaveTextContent("That doesn't look like a Solana address.");
    expect(onLookup).not.toHaveBeenCalled();

    const address = Keypair.generate().publicKey.toBase58();
    await user.clear(field);
    await user.type(field, address);
    await user.click(screen.getByRole("button", { name: "View Wrapped" }));
    expect(onLookup).toHaveBeenCalledWith(address);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the server limit without spelling out how many", () => {
    renderWithProviders(<WrappedAddressForm error={LIMIT} onLookup={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(LIMIT);
    expect(screen.getByRole("alert").textContent).not.toMatch(/\d/);
  });
});
