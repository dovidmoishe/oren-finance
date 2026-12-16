'use client';

import { AtSign as AtSignIcon, X as XIcon } from "lucide-react";
import { AgentAvatar } from "@/components/agents/agent-avatar";
import { cn } from "@/components/ui";
import type { AgentMention } from "@/hooks/use-agent-mention";
import { useT } from "@/i18n/i18n";

export const MENTION_LISTBOX_ID = "oren-agent-mention-options";

/** The agents matching the "@query" being typed, above the composer. */
export function AgentMentionPicker({ mention }: { mention: AgentMention }) {
  const t = useT();
  if (!mention.open) return null;
  return (
    <ul
      aria-label={t("agents.mention.label")}
      className="absolute inset-x-0 bottom-full mb-1.5 max-h-56 overflow-y-auto rounded-2xl border border-border bg-panel p-1.5 shadow-xl"
      id={MENTION_LISTBOX_ID}
      role="listbox"
    >
      {mention.options.map((agent, index) => (
        <li
          aria-selected={index === mention.activeIndex}
          className={cn(
            "flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm",
            index === mention.activeIndex ? "bg-panel-subtle text-foreground" : "text-muted",
          )}
          id={`${MENTION_LISTBOX_ID}-${index}`}
          key={agent.id}
          // mousedown keeps focus in the composer.
          onMouseDown={(event) => {
            event.preventDefault();
            mention.pick(agent);
          }}
          role="option"
        >
          <AgentAvatar seed={agent.id} size="sm" />
          <span className="min-w-0 flex-1 truncate font-medium">{agent.name}</span>
        </li>
      ))}
    </ul>
  );
}

/** The tagged agent in the composer, removable. */
export function AgentMentionChip({ mention, disabled }: { mention: AgentMention; disabled?: boolean }) {
  const t = useT();
  if (!mention.selected) return null;
  const { name } = mention.selected;
  return (
    <span className="inline-flex max-w-full items-center gap-1 self-start rounded-xl border border-border bg-panel p-0.5 text-foreground text-xs font-medium">
      <AgentAvatar seed={mention.selected.id} size="sm" />
      <span className="truncate">{`@${name}`}</span>
      <button
        aria-label={t("agents.mention.remove", { name })}
        className="grid size-5 shrink-0 place-items-center rounded-full text-muted hover:bg-panel-subtle hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50 pointer-coarse:size-7"
        disabled={disabled}
        onClick={mention.clear}
        type="button"
      >
        <XIcon aria-hidden="true" size={12} strokeWidth={2} />
      </button>
    </span>
  );
}

/** Starts a mention, for touch users and anyone who does not know to type "@". */
export function AgentMentionButton({ mention, disabled, onStart }: { mention: AgentMention; disabled?: boolean; onStart: () => void }) {
  const t = useT();
  if (!mention.available) return null;
  return (
    <button
      aria-label={t("agents.mention.button")}
      className="grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-panel hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50 pointer-coarse:size-11"
      disabled={disabled}
      onClick={() => {
        mention.start();
        onStart();
      }}
      title={t("agents.mention.button")}
      type="button"
    >
      <AtSignIcon aria-hidden="true" size={16} strokeWidth={1.5} />
    </button>
  );
}
