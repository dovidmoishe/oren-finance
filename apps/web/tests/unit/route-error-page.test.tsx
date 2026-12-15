// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/brand/oren-logo", () => ({ OrenLogo: () => null }));

import TerminalError from "@/app/app/error";
import { RouteErrorPage } from "@/components/errors";
import fr from "@/i18n/messages/fr.json";

beforeEach(() => {
  // The boundary logs the error it caught.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("route error page", () => {
  it("shows English copy without the translation provider, as the global boundary does", () => {
    render(<RouteErrorPage reset={() => {}} />);
    expect(screen.getByRole("heading", { name: "We lost the trail for a moment." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows the app's error page in the visitor's language", () => {
    render(
      <NextIntlClientProvider locale="fr" messages={fr} timeZone="UTC">
        <TerminalError error={new Error("boom")} reset={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("heading", { name: fr.errors.title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.errors.tryAgain })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: fr.errors.imageAlt })).toBeInTheDocument();
  });
});
