import { readFileSync } from "node:fs";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { signInErrorKey } from "@/components/auth/sign-in-error";
import { formatCompactCurrency } from "@/components/ui/utils";
import en from "@/i18n/messages/en.json";
import { renderWithProviders } from "./support/render";

vi.mock("@privy-io/react-auth", () => ({ Captcha: () => null }));
const { EmailLogin } = await import("@/components/auth/email-login");

describe("sign-in errors", () => {
  it("turns known Privy failures into catalog keys and logs the raw message instead of showing it", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(signInErrorKey({ privyErrorCode: "invalid_credentials", message: "Invalid code" }, "verify")).toBe("auth.codeInvalid");
    expect(signInErrorKey(new Error("This code is invalid or expired"), "verify")).toBe("auth.codeInvalid");
    expect(signInErrorKey({ privyErrorCode: "too_many_requests", message: "Too many requests" }, "send")).toBe("auth.rateLimited");
    expect(signInErrorKey(new Error("Invalid email address"), "send")).toBe("auth.emailInvalid");
    expect(signInErrorKey({ code: "disallowed_plus_email" }, "send")).toBe("auth.emailInvalid");
    expect(signInErrorKey(new TypeError("Failed to fetch"), "send")).toBe("auth.network");
    expect(signInErrorKey({ privyErrorCode: "client_request_timeout" }, "verify")).toBe("auth.network");
    expect(signInErrorKey(new Error("Privy exploded: raw sdk text"), "send")).toBe("auth.sendFailed");
    expect(signInErrorKey(new Error("Privy exploded: raw sdk text"), "verify")).toBe("auth.verifyFailed");
    expect(logged).toHaveBeenCalledTimes(9);
    expect(String(logged.mock.calls[8][0])).toMatch(/raw sdk text/);
  });

  it("shows catalog copy when sending the code fails, never the SDK's message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    const sendCode = vi.fn().mockRejectedValue(new Error("Privy exploded: raw sdk text"));
    renderWithProviders(<EmailLogin sendCode={sendCode} loginWithCode={vi.fn()} />);
    await user.type(screen.getByLabelText("Email address"), "you@example.test");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(sendCode).toHaveBeenCalledWith({ email: "you@example.test" });
    expect(await screen.findByText(en.auth.sendFailed)).toBeInTheDocument();
    expect(screen.queryByText(/raw sdk text/)).not.toBeInTheDocument();
  });
});

describe("sign-in copy", () => {
  it("is translated in every language", () => {
    const skip = new Set(["codePlaceholder"]);
    for (const locale of ["de", "fr", "zh-CN", "zh-TW", "id", "vi", "uk", "pt-BR"]) {
      const auth = JSON.parse(readFileSync(`i18n/messages/${locale}.json`, "utf8")).auth;
      for (const [key, value] of Object.entries(en.auth)) {
        if (skip.has(key) || /^[^A-Za-z]*$/.test(value) || value.includes("@")) continue;
        expect(auth[key], `${locale} auth.${key}`).not.toBe(value);
      }
    }
  });

  it("renders the email step from the catalog", () => {
    renderWithProviders(<EmailLogin sendCode={vi.fn()} loginWithCode={vi.fn()} />);
    expect(screen.getByText("Sign in to Oren")).toBeInTheDocument();
    expect(screen.getByText(/one-time code/)).toBeInTheDocument();
    expect(screen.getByLabelText("Email address")).toHaveAttribute("placeholder", "you@example.com");
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    expect(screen.queryByText(/Unable to send a code/)).not.toBeInTheDocument();
  });

  it("leads the /login page with its own heading and keeps the field label for screen readers", () => {
    renderWithProviders(<EmailLogin standalone sendCode={vi.fn()} loginWithCode={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Log in or sign up" })).toBeInTheDocument();
    expect(screen.getByText("Email address")).toHaveClass("sr-only");
    expect(screen.queryByText("Sign in to Oren")).not.toBeInTheDocument();
  });

  it("formats compact USD liquidity for the active locale, with a dash when unknown", () => {
    const english = formatCompactCurrency(1_200_000, "en");
    const german = formatCompactCurrency(1_200_000, "de");
    expect(english).toMatch(/\$1\.20?M/);
    expect(german).not.toBe(english);
    expect(german).toMatch(/1,2/);
    expect(formatCompactCurrency(undefined, "en")).toBe("—");
  });
});
