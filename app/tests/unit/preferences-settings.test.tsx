// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PreferencesSettings } from "@/components/settings/preferences-settings";
import type { Preferences } from "@/services/preferences-service";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({ request: vi.fn(), token: vi.fn(async () => "jwt") }));

vi.mock("@/services/preferences-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/preferences-service")>()),
  requestPreferences: mocks.request,
}));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({
    ready: true,
    authenticated: true,
    configured: true,
    userId: "user-1",
    email: "ada@example.test",
    getAccessToken: mocks.token,
  }),
}));

const saved: Preferences = { sectors: ["energy"], morningBrief: true, breakingNews: false, briefTime: "07:30", timeZone: "Europe/London" };

function fail(message: string) {
  return async () => {
    throw new Error(message);
  };
}

describe("PreferencesSettings", () => {
  beforeEach(() => {
    mocks.request.mockReset();
  });

  it("shows the saved preferences once they load", async () => {
    mocks.request.mockResolvedValue({ preferences: saved, emailEligible: true });
    renderWithProviders(<PreferencesSettings />);
    expect(await screen.findByDisplayValue("Europe/London")).toBeInTheDocument();
    expect(screen.getByDisplayValue("07:30")).toBeInTheDocument();
  });

  it("offers a retry when loading fails", async () => {
    mocks.request.mockImplementationOnce(fail("down")).mockResolvedValue({ preferences: saved, emailEligible: true });
    renderWithProviders(<PreferencesSettings />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load your preferences.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByDisplayValue("Europe/London")).toBeInTheDocument();
  });

  it("saves the draft once and shows the server's copy", async () => {
    mocks.request.mockResolvedValueOnce({ preferences: saved, emailEligible: true });
    renderWithProviders(<PreferencesSettings />);
    fireEvent.change(await screen.findByDisplayValue("Europe/London"), { target: { value: " UTC " } });
    mocks.request.mockResolvedValueOnce({ preferences: { ...saved, timeZone: "UTC" }, emailEligible: true });
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(await screen.findByText("Preferences saved.")).toBeInTheDocument();
    const [, , body] = mocks.request.mock.calls[1];
    expect(body).toMatchObject({ timeZone: "UTC", sectors: ["energy"] });
    expect(screen.getByDisplayValue("UTC")).toBeInTheDocument();
  });

  it("reports a failed save without retrying it", async () => {
    mocks.request.mockResolvedValueOnce({ preferences: saved, emailEligible: true }).mockImplementation(fail("nope"));
    renderWithProviders(<PreferencesSettings />);
    await screen.findByDisplayValue("Europe/London");
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t save your preferences.");
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
  });
});
