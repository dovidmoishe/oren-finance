"use client";

import { useAgentModelsQuery } from "@/hooks/queries/agent-models";
import { useT } from "@/i18n/i18n";
import { useAgentStore } from "@/store/agent-store";
import type { AgentModelOption, AgentModelProvider } from "@/types";

/** The default model's id; its name is a word, not a product, so it is translated. */
const FAST = "fast";

export interface AgentModelInfo {
  label: string;
  provider: AgentModelProvider;
}

/** A model's display name: the server's label, with the default model's name translated. */
export function useAgentModelLabel() {
  const t = useT();
  return (model: Pick<AgentModelOption, "id" | "label">) =>
    model.id === FAST ? t("agent.modelPicker.models.fast") : model.label;
}

/**
 * Name and provider of the model that wrote a reply, from the models the
 * server offers. An id it no longer offers shows nothing.
 */
export function useAgentModelInfo(
  id: string | undefined,
): AgentModelInfo | undefined {
  const label = useAgentModelLabel();
  const walletAddress = useAgentStore((state) => state.walletAddress);
  const { data } = useAgentModelsQuery(id ? walletAddress : undefined);
  const offered = id
    ? data?.models.find((model) => model.id === id)
    : undefined;
  return offered
    ? { label: label(offered), provider: offered.provider }
    : undefined;
}
