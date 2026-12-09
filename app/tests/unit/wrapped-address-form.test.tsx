import { Keypair } from "@solana/web3.js";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WrappedAddressForm } from "@/components/wrapped/wrapped-address-form";

describe("WrappedAddressForm", () => {
  it("keeps an invalid address local and submits a real one", async () => {
    const onLookup = vi.fn();
    const user = userEvent.setup();
    render(<WrappedAddressForm onLookup={onLookup} />);

    await user.type(screen.getByLabelText("Or paste a Solana address"), "not-a-wallet");
    await user.click(screen.getByRole("button", { name: "View Wrapped" }));
    expect(screen.getByRole("alert")).toHaveTextContent("That doesn't look like a Solana address.");
    expect(onLookup).not.toHaveBeenCalled();

    const address = Keypair.generate().publicKey.toBase58();
    await user.clear(screen.getByLabelText("Or paste a Solana address"));
    await user.type(screen.getByLabelText("Or paste a Solana address"), address);
    await user.click(screen.getByRole("button", { name: "View Wrapped" }));
    expect(onLookup).toHaveBeenCalledWith(address);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the server limit", () => {
    render(<WrappedAddressForm error="You've looked up 3 different wallets in the last 24 hours." onLookup={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("3 different wallets");
  });
});