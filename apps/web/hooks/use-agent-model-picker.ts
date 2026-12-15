"use client";

import { useEffect } from "react";
import { useAgentModelsQuery, useSaveAgentModel } from "@/hooks/queries/agent-models";
import { useAgentStore } from "@/store/agent-store";
import type { AgentModelPickerProps } from "@/components/agent/agent-composer-view";

/**
 * The composer's chat model menu: the server's enabled models, the saved
 * choice, and the allowance left for the open wallet. Picking a model sends
 * it with every message and saves it for next time. Undefined while loading
 * or when the server offers one model.
 */
export function useAgentModelPicker(): AgentModelPickerProps | undefined {
  const walletAddress = useAgentStore((state) => state.walletAddress);
  const picked = useAgentStore((state) => state.model);
  const setModel = useAgentStore((state) => state.setModel);
  const query = useAgentModelsQuery(walletAddress);
  const save = useSaveAgentModel(walletAddress);
  const data = query.data;
  const pickedIsOffered = Boolean(picked && data?.models.some((model) => model.id === picked));

  useEffect(() => {
    // A model switched off since it was picked would be refused; fall back to the saved choice.
    if (data && picked && !pickedIsOffered) setModel(undefined);
  }, [data, picked, pickedIsOffered, setModel]);

  if (!data || data.models.length < 2) return undefined;
  return {
    models: data.models,
    selected: pickedIsOffered && picked ? picked : data.selected,
    allowance: data.allowance,
    saveFailed: save.isError,
    onOpen: () => void query.refetch(),
    onSelect: (id) => {
      setModel(id);
      save.mutate(id);
    },
  };
}
