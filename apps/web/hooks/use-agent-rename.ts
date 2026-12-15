"use client";

import { useState } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useRenameAgent } from "@/hooks/queries/strategies";
import { useT } from "@/i18n/i18n";
import { AGENT_NAME_MAX, normalizeAgentName } from "@/lib/agents";

/**
 * Renaming an agent inline: the draft, its one rule (at most 40 characters
 * once trimmed; blank goes back to the playbook's name) and the save.
 */
export function useAgentRename(runId: string, currentName: string) {
  const t = useT();
  const auth = useOrenAuth();
  const rename = useRenameAgent(auth.authenticated ? auth.userId : undefined, runId, auth.getAccessToken);
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft === null ? "" : normalizeAgentName(draft);
  const problem = name.length > AGENT_NAME_MAX ? t("agents.rename.tooLong", { max: AGENT_NAME_MAX }) : null;
  const failed = rename.error ? rename.error.message || t("agents.rename.failed") : null;

  return {
    editing: draft !== null,
    draft: draft ?? "",
    setDraft,
    busy: rename.isPending,
    error: problem ?? failed,
    start() {
      rename.reset();
      setDraft(currentName);
    },
    cancel() {
      rename.reset();
      setDraft(null);
    },
    save() {
      if (draft === null || problem || rename.isPending) return;
      if (name === currentName) {
        setDraft(null);
        return;
      }
      rename.mutate(name, { onSuccess: () => setDraft(null) });
    },
  };
}
