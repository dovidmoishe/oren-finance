// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RunFindings } from "@/components/strategies/run-findings";
import { parseFindings, proposalLines, type RunFinding } from "@/lib/strategy-watch";
import { renderWithProviders } from "./support/render";

const finding: RunFinding = {
  id: "f1",
  kind: "skips_repeat",
  status: "open",
  note: "3 buys were skipped in the last 10 trading days by your largest single buy.",
  noteModel: "cencori/gpt-5.5",
  facts: {},
  proposal: {
    params: [],
    limits: {
      from: ["Assets it may buy: NVDA", "Largest single buy: $500"],
      to: ["Assets it may buy: NVDA", "Largest single buy: $1,000"],
    },
    reason: "Let each buy reach its target size.",
  },
  openedAt: "2026-12-10T22:00:00.000Z",
};

describe("RunFindings", () => {
  it("shows the agent's note and the change, and applies it on a tap", () => {
    const onAct = vi.fn();
    renderWithProviders(<RunFindings findings={[finding]} loading={false} busyId={null} error={null} ended={false} onAct={onAct} />);
    expect(screen.getByText(finding.note)).toBeTruthy();
    expect(screen.getByText(/From your agent/)).toBeTruthy();
    expect(screen.getByText("Largest single buy: $500 → $1,000")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apply change" }));
    expect(onAct).toHaveBeenCalledWith("f1", "apply");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onAct).toHaveBeenCalledWith("f1", "dismiss");
  });

  it("offers only Dismiss when there is no change, and nothing on an ended run", () => {
    const plain = { ...finding, proposal: null, noteModel: "template" };
    const { unmount } = renderWithProviders(<RunFindings findings={[plain]} loading={false} busyId={null} error={null} ended={false} onAct={() => {}} />);
    expect(screen.queryByRole("button", { name: "Apply change" })).toBeNull();
    expect(screen.getByText(/From Oren's checks/)).toBeTruthy();
    unmount();
    renderWithProviders(<RunFindings findings={[plain]} loading={false} busyId={null} error={null} ended onAct={() => {}} />);
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
  });

  it("says when nothing needs attention", () => {
    renderWithProviders(<RunFindings findings={[]} loading={false} busyId={null} error={null} ended={false} onAct={() => {}} />);
    expect(screen.getByText("Nothing needs your attention.")).toBeTruthy();
  });
});

describe("RunFindings retest link", () => {
  it("links a drift finding to the retest it came from", () => {
    const drift = { ...finding, kind: "drift", proposal: null, facts: { testId: "t-1" } };
    renderWithProviders(<RunFindings findings={[drift]} loading={false} busyId={null} error={null} ended={false} onAct={() => {}} />);
    expect(screen.getByRole("link", { name: /See the retest/ }).getAttribute("href")).toBe("/app/agents/tests/t-1");
  });
});

describe("findings parsing", () => {
  it("refuses a malformed response", () => {
    expect(() => parseFindings({ findings: [{ id: 1 }] })).toThrow();
    expect(parseFindings({ findings: [{ ...finding, facts: { a: 1 }, seenAt: finding.openedAt }] })[0].id).toBe("f1");
  });

  it("lists changed settings and limits only", () => {
    expect(proposalLines({ params: [{ name: "days", label: "Average length", from: 80, to: 50 }], limits: null, reason: "" })).toEqual([
      "Average length: 80 → 50",
    ]);
  });
});
