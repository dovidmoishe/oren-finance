// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AgentMessageBody } from "@/components/agent/agent-message-body";
import { renderWithProviders } from "./support/render";

describe("AgentMessageBody", () => {
  it("renders a heading, a list and a table the agent wrote", () => {
    renderWithProviders(<AgentMessageBody content={"### Rotation\n\n1. Buy NVDA\n   - check the 200-day average\n\n| Stock | Weight |\n|--|--:|\n| NVDA | 40% |"} />);
    expect(screen.getByRole("heading", { name: "Rotation" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Buy NVDA", "check the 200-day average"]);
    expect(screen.getByRole("columnheader", { name: "Weight" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "NVDA" })).toBeInTheDocument();
  });
});

it("shows the actual destination beside a misleading agent link", () => {
  renderWithProviders(<AgentMessageBody content="[oren.finance](https://example.org/path)" />);
  expect(screen.getByRole("link")).toHaveTextContent("oren.finance (example.org)");
});
