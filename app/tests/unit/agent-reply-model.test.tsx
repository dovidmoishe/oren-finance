// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AgentReplyModel } from "@/components/agent/agent-reply-model";
import { renderWithProviders } from "./support/render";

const getAgentModels = vi.fn();
vi.mock("@/services/agent-service", () => ({
  getAgentModels: (...args: unknown[]) => getAgentModels(...args),
  saveAgentModel: vi.fn(),
  getAgentThreadMessages: vi.fn(),
  streamAgentMessage: vi.fn(),
}));

describe("AgentReplyModel", () => {
  it("names the model that wrote a reply without asking the server", () => {
    renderWithProviders(<AgentReplyModel model="claude-opus" />);
    expect(screen.getByLabelText("Written by Claude Opus")).toHaveTextContent("Claude Opus");
    expect(getAgentModels).not.toHaveBeenCalled();
  });

  it("shows nothing for replies saved before models were recorded", () => {
    const { container } = renderWithProviders(<AgentReplyModel model={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
