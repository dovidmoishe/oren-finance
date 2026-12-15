"use client";

import { useState, type KeyboardEvent } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useStrategyAccessQuery, useStrategyRunsQuery } from "@/hooks/queries/strategies";
import { useAgentStore } from "@/store";
import type { AgentTag } from "@/types";

/** A trailing "@word" in the composer: the mention being typed. */
const MENTION = /(^|\s)@([^\s@]*)$/;

/** The "@query" being typed at the end of the text, or null. */
export function mentionQuery(text: string): string | null {
  const match = MENTION.exec(text);
  return match ? match[2] : null;
}

/** The text without the trailing "@query", once an agent is picked. */
export function withoutMention(text: string): string {
  return text.replace(MENTION, "$1");
}

/** Agents whose name contains the query, case-insensitively, in list order. */
export function matchAgents(agents: AgentTag[], query: string): AgentTag[] {
  const q = query.toLocaleLowerCase();
  return agents.filter((a) => a.name.toLocaleLowerCase().includes(q));
}

export interface AgentMention {
  /** The user's agents that can be tagged; empty hides the feature. */
  available: boolean;
  /** The tagged agent, shown as a chip; it answers the next message. */
  selected?: AgentTag;
  /** The picker's options while "@query" is being typed. */
  options: AgentTag[];
  open: boolean;
  activeIndex: number;
  pick: (agent: AgentTag) => void;
  clear: () => void;
  /** Opens the picker from the @ button by adding "@" to the text. */
  start: () => void;
  /** Arrow keys, Enter, Tab and Escape while the picker is open; true when handled. */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
}

/**
 * Tagging one of the user's agents in the Oren composer. Typing "@" (or the
 * @ button) opens a picker of the non-ended agents; picking one replaces the
 * "@query" with a chip, and the message goes to that agent. Only for users
 * with strategy access.
 */
export function useAgentMention(composer: string, setComposer: (value: string) => void): AgentMention {
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const access = useStrategyAccessQuery(userId, auth.getAccessToken);
  const runs = useStrategyRunsQuery(access.data?.enabled ? userId : undefined, auth.getAccessToken);
  const selected = useAgentStore((state) => state.agentTag);
  const setAgentTag = useAgentStore((state) => state.setAgentTag);
  const [active, setActive] = useState(0);
  // The text the user dismissed the picker on; it reopens once the text changes.
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);

  const agents: AgentTag[] = access.data?.enabled
    ? (runs.data ?? []).filter((r) => r.status !== "ended").map((r) => ({ id: r.id, name: r.name }))
    : [];
  const query = agents.length ? mentionQuery(composer) : null;
  const options = query === null ? [] : matchAgents(agents, query);
  const open = options.length > 0 && dismissedAt !== composer;
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));

  const pick = (agent: AgentTag) => {
    setAgentTag(agent);
    setComposer(withoutMention(composer));
    setActive(0);
  };

  return {
    available: agents.length > 0,
    selected,
    options,
    open,
    activeIndex,
    pick,
    clear: () => setAgentTag(undefined),
    start: () => {
      setDismissedAt(null);
      setComposer(composer && !/\s$/.test(composer) ? `${composer} @` : `${composer}@`);
    },
    onKeyDown(event) {
      if (!open) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((activeIndex + step + options.length) % options.length);
      } else if (event.key === "Enter" || event.key === "Tab") {
        pick(options[activeIndex]);
      } else if (event.key === "Escape") {
        // Closes the picker only, not the chat panel behind it.
        event.stopPropagation();
        setDismissedAt(composer);
      } else {
        return false;
      }
      event.preventDefault();
      return true;
    },
  };
}
