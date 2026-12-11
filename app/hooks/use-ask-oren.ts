"use client";

import { useOrenAuth } from "@/components/auth/auth-context";
import { useT } from "@/i18n/i18n";
import { useAgentStore } from "@/store";
import type { AgentTag } from "@/types";

/**
 * Opens the Oren chat from the agents pages: to talk to one agent (tagged in
 * the composer, the user types the question) or to ask Oren to build a new
 * one from the user's own words (sent at once). Both start a new conversation.
 */
export function useAskOren() {
  const t = useT();
  const auth = useOrenAuth();
  const busy = useAgentStore((state) => state.isSending);
  const setPanelOpen = useAgentStore((state) => state.setPanelOpen);
  const newChat = useAgentStore((state) => state.newChat);
  const setAgentTag = useAgentStore((state) => state.setAgentTag);
  const sendMessage = useAgentStore((state) => state.sendMessage);
  const address = auth.authenticated ? auth.address : undefined;

  return {
    /** False until the wallet is ready, and while Oren is still answering. */
    canAsk: Boolean(address) && !busy,
    askAgent(agent: AgentTag) {
      if (!address || busy) return;
      newChat(address);
      setAgentTag(agent);
      setPanelOpen(true);
    },
    describe(idea: string) {
      const text = idea.trim();
      if (!address || busy || !text) return;
      newChat(address);
      setPanelOpen(true);
      void sendMessage(t("agents.describe.prompt", { idea: text }), address, undefined, null);
    },
  };
}
