import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useContext, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { AuthContext, type OrenAuth } from "@/components/auth/auth-context";
import { WrappedExperience } from "@/components/wrapped/wrapped-experience";
import { renderWithProviders } from "./support/render";

function Auth({ children, value }: { children: ReactNode; value: Partial<OrenAuth> }) {
  const auth = useContext(AuthContext);
  return <AuthContext.Provider value={{ ...auth, configured: true, ready: true, ...value }}>{children}</AuthContext.Provider>;
}

describe("Wrapped for an account signed in with X only", () => {
  it("asks for an email, since the wallet is made only once there is one", async () => {
    const linkEmail = vi.fn();
    renderWithProviders(
      <Auth value={{ authenticated: true, userId: "did:privy:1", walletNeedsEmail: true, walletPreparing: false, linkEmail, wallets: [] }}>
        <WrappedExperience />
      </Auth>,
    );
    const wrap = screen.getByRole("button", { name: /Wrap my year/ });
    expect(wrap).toBeEnabled();
    await userEvent.click(wrap);
    expect(linkEmail).toHaveBeenCalledOnce();
  });
});
