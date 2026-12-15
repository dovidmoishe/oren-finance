// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentReplyModel } from "@/components/agent/agent-reply-model";
import { useAgentStore } from "@/store/agent-store";
import type { AgentModelsResponse } from "@/types";
import { renderWithProviders } from "./support/render";

const getAgentModels = vi.fn();
vi.mock("@/services/agent-service", () => ({
  getAgentModels: (...args: unknown[]) => getAgentModels(...args),
  saveAgentModel: vi.fn(),
  getAgentThreadMessages: vi.fn(),
  streamAgentMessage: vi.fn(),
}));

const offered: AgentModelsResponse = {
  models: [
    { id: "fast", label: "Fast", provider: "openai", providerName: "OpenAI", weight: 1, canAuthor: false },
    { id: "grok", label: "Grok 4.7", provider: "xai", providerName: "xAI", weight: 2, canAuthor: false },
  ],
  selected: "fast",
  defaultModel: "fast",
  allowance: null,
};

describe("AgentReplyModel", () => {
  beforeEach(() => {
    getAgentModels.mockResolvedValue(offered);
    useAgentStore.setState({ walletAddress: "wallet-1" });
  });

  it("names the model that wrote a reply from the server's catalog, including ones added since this build", async () => {
    renderWithProviders(<AgentReplyModel model="grok" />);
    expect(await screen.findByLabelText("Written by Grok 4.7")).toHaveTextContent("Grok 4.7");
  });

  it("shows nothing for replies saved before models were recorded", () => {
    const { container } = renderWithProviders(<AgentReplyModel model={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
