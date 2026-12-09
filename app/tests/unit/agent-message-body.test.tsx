import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AgentMessageBody } from "@/components/agent/agent-message-body";
import { renderWithProviders } from "./support/render";

describe("AgentMessageBody", () => {
  it("keeps numbers on a top-level list and steps nested items in", () => {
    renderWithProviders(<AgentMessageBody content={"1. Buy NVDA\n2. Review next week\n   - check the 200-day average"} />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    const [first, second, nested] = screen.getAllByRole("listitem");
    expect(first.className).toBe("");
    expect(second.className).toBe("");
    expect(nested).toHaveClass("ml-5");
  });

  it("renders a heading and a table the agent wrote", () => {
    renderWithProviders(<AgentMessageBody content={"### Rotation\n\n| Stock | Weight |\n|--|--:|\n| NVDA | 40% |"} />);
    expect(screen.getByRole("heading", { name: "Rotation" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Weight" })).toHaveClass("text-right");
    expect(screen.getByRole("cell", { name: "NVDA" })).toBeInTheDocument();
  });
});
