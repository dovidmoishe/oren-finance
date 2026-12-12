"use client";

import { useAgentModelsQuery } from "@/hooks/queries/agent-models";
import { useT, type MessageKey } from "@/i18n/i18n";
import { useAgentStore } from "@/store/agent-store";
import type { AgentModelOption, AgentModelProvider } from "@/types";

/** Translated names and providers for the catalog ids in api/src/agent/models/catalog.ts. */
const CATALOG: Record<
  string,
  { key: MessageKey; provider: AgentModelProvider }
> = {
  fast: { key: "agent.modelPicker.models.fast", provider: "openai" },
  "gpt-5.5": { key: "agent.modelPicker.models.gpt55", provider: "openai" },
  "claude-sonnet": {
    key: "agent.modelPicker.models.claudeSonnet",
    provider: "anthropic",
  },
  "claude-opus": {
    key: "agent.modelPicker.models.claudeOpus",
    provider: "anthropic",
  },
};

export interface AgentModelInfo {
  label: string;
  provider: AgentModelProvider;
}

/** A model's display name: the translated catalog name, else the server's label. */
export function useAgentModelLabel() {
  const t = useT();
  return (model: Pick<AgentModelOption, "id" | "label">) => {
    const known = CATALOG[model.id];
    return known ? t(known.key) : model.label;
  };
}

/**
 * Name and provider of the model that wrote a reply. Known catalog ids resolve
 * without a request; anything else is looked up in the models on offer, and
 * an id neither knows shows nothing.
 */
export function useAgentModelInfo(
  id: string | undefined,
): AgentModelInfo | undefined {
  const t = useT();
  const walletAddress = useAgentStore((state) => state.walletAddress);
  const known = id ? CATALOG[id] : undefined;
  const { data } = useAgentModelsQuery(
    id && !known ? walletAddress : undefined,
  );
  if (!id) return undefined;
  if (known) return { label: t(known.key), provider: known.provider };
  const offered = data?.models.find((model) => model.id === id);
  return offered
    ? { label: offered.label, provider: offered.provider }
    : undefined;
}
