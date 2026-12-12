// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackModal } from "@/components/feedback/feedback-modal";
import type { FeedbackTicket } from "@/types";
import { renderWithProviders } from "./support/render";

const mocks = vi.hoisted(() => ({ list: vi.fn(), submit: vi.fn(), token: vi.fn(async () => "jwt") }));

vi.mock("@/services/feedback-service", () => ({ listFeedback: mocks.list, submitFeedback: mocks.submit }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app" }));
vi.mock("@/components/auth/auth-context", () => ({
  useOrenAuth: () => ({ ready: true, authenticated: true, address: "wallet-1", getAccessToken: mocks.token }),
}));

const ticket = (id: string, subject: string) =>
  ({ id, subject, status: "open", kind: "feedback", createdAt: "2026-12-01T00:00:00.000Z" }) as FeedbackTicket;

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});

describe("FeedbackModal", () => {
  beforeEach(() => {
    mocks.list.mockReset();
    mocks.submit.mockReset();
  });

  it("treats a history that fails to load as empty", async () => {
    mocks.list.mockImplementation(async () => {
      throw new Error("down");
    });
    renderWithProviders(<FeedbackModal onClose={() => {}} />);
    expect(await screen.findByText("Nothing sent yet.")).toBeInTheDocument();
  });

  it("sends once and puts the new ticket at the top of the history", async () => {
    mocks.list.mockResolvedValue([ticket("t-old", "Earlier note")]);
    mocks.submit.mockResolvedValue(ticket("t-new", "Charts are slow"));
    renderWithProviders(<FeedbackModal onClose={() => {}} />);
    await screen.findByText("Earlier note");
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Charts are slow" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "The markets chart takes a while to appear." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Thanks, we got it.")).toBeInTheDocument();
    const history = screen.getByRole("region", { name: "Your requests" });
    await waitFor(() => expect(within(history).getAllByRole("listitem")[0]).toHaveTextContent("Charts are slow"));
    expect(mocks.submit).toHaveBeenCalledTimes(1);
    expect(mocks.submit.mock.calls[0][1]).toBe("wallet-1");
  });
});
