'use client';

import { useId, type RefObject } from 'react';
import {
  ArrowUp as ArrowUpIcon,
  Check as CheckIcon,
  ChevronDown as ChevronDownIcon,
  CircleStop as CircleStopIcon,
} from "lucide-react";

import { Button, cn } from '@/components/ui';
import { useAnchoredPopover } from '@/hooks/use-anchored-popover';
import { useTouchTap } from '@/hooks/use-touch-tap';
import { useT } from "@/i18n/i18n";
import type { AgentModelOption } from '@/types';
import type { AgentMention } from '@/hooks/use-agent-mention';
import { useAgentModelLabel } from './agent-model-info';
import { AgentMentionButton, AgentMentionChip, AgentMentionPicker, MENTION_LISTBOX_ID } from './agent-mention-view';
import { ModelMark } from './model-mark';

export function resizeAgentComposer(textarea: HTMLTextAreaElement) {
  textarea.style.height = 'auto';
  const maxHeight = Number.parseFloat(window.getComputedStyle(textarea).maxHeight) || 112;
  textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
}

/** The chat model choice shown in the composer; left out when only one model is offered. */
export interface AgentModelPickerProps {
  models: AgentModelOption[];
  selected: string;
  onSelect: (id: string) => void;
  /** Called as the menu opens, to refresh the allowance left. */
  onOpen?: () => void;
  allowance?: { remaining: number; limit: number } | null;
  saveFailed?: boolean;
}

export function AgentModelPicker({ models, selected, onSelect, onOpen, allowance, saveFailed }: AgentModelPickerProps) {
  const t = useT();
  const id = useId();
  const { trigger, menu, onBeforeToggle, onToggle } = useAnchoredPopover();
  const label = useAgentModelLabel();
  const touchTap = useTouchTap(choose);
  const current = models.find((model) => model.id === selected) ?? models[0];
  if (models.length < 2 || !current) return null;

  const providers = new Map<string, AgentModelOption[]>();
  for (const model of models) {
    const options = providers.get(model.provider);
    if (options) options.push(model);
    else providers.set(model.provider, [model]);
  }

  function choose(modelId: string) {
    onSelect(modelId);
    menu.current?.hidePopover();
    trigger.current?.focus();
  }

  return (
    <>
      <button
        aria-label={t("agent.modelPicker.change", { model: label(current) })}
        className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-4 text-muted transition-colors hover:bg-panel-subtle hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus pointer-coarse:h-9"
        popoverTarget={id}
        ref={trigger}
        title={t("agent.modelPicker.label")}
        type="button"
      >
        <ModelMark className="size-3" provider={current.provider} />
        {label(current)}
        <ChevronDownIcon aria-hidden="true" size={12} strokeWidth={1.5} />
      </button>
      <div
        className="oren-account-menu"
        id={id}
        onBeforeToggle={onBeforeToggle}
        onToggle={(event) => {
          onToggle(event);
          if (event.newState === "open") onOpen?.();
        }}
        popover="auto"
        ref={menu}
      >
        <div
          aria-label={t("agent.modelPicker.label")}
          className="oren-account-menu-surface w-72 max-w-full overflow-hidden rounded-2xl border border-border bg-panel p-1.5 text-foreground shadow-xl"
          role="group"
        >
          {/* The server can offer a dozen models: the list scrolls, the allowance stays put. */}
          <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">
            {Array.from(providers, ([provider, options]) => (
              <div key={provider} role="group" aria-label={options[0].providerName}>
                <p className="px-3 pt-2 pb-1 text-xs font-medium text-muted">{options[0].providerName}</p>
                {options.map((model) => {
                  const isSelected = model.id === current.id;
                  return (
                    <button
                      aria-pressed={isSelected}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-start hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus",
                        isSelected ? "text-foreground" : "text-muted",
                      )}
                      key={model.id}
                      onClick={() => choose(model.id)}
                      {...touchTap(model.id)}
                      type="button"
                    >
                      <ModelMark className="size-4" provider={model.provider} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{label(model)}</span>
                        <span className="block text-[11px] leading-4 text-muted tabular-nums">
                          {t("agent.modelPicker.weight", { weight: model.weight })}
                        </span>
                        {model.canAuthor ? (
                          <span className="block text-[11px] leading-4 text-muted">{t("agent.modelPicker.author")}</span>
                        ) : null}
                      </span>
                      {isSelected ? <CheckIcon aria-hidden="true" size={16} strokeWidth={2} /> : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {allowance ? (
            <p className="border-t border-border px-3 pb-1 pt-2 text-[11px] leading-4 text-muted tabular-nums">
              {t("agent.modelPicker.remaining", { remaining: allowance.remaining, limit: allowance.limit })}
            </p>
          ) : null}
          {saveFailed ? (
            <p className="px-3 pb-1 pt-1 text-[11px] leading-4 text-error" role="alert">
              {t("agent.modelPicker.saveError")}
            </p>
          ) : null}
        </div>
      </div>
    </>
  );
}

export function AgentComposerView({
  placeholder,
  connected,
  isSending,
  composer,
  composerRef,
  onComposerChange,
  onSubmit,
  onStop,
  modelPicker,
  mention,
}: {
  placeholder: string;
  connected: boolean;
  isSending: boolean;
  composer: string;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onComposerChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  modelPicker?: AgentModelPickerProps;
  /** Tagging one of the user's agents; left out where there are none to tag. */
  mention?: AgentMention;
}) {
  const t = useT();
  const showPicker = Boolean(modelPicker && modelPicker.models.length > 1);
  const tagged = mention?.selected;
  return (
    <footer className="min-w-0 shrink-0 border-t border-border bg-panel px-3 py-2.5 sm:px-4">
      <div className="relative min-w-0">
        {mention ? <AgentMentionPicker mention={mention} /> : null}
        <div className="flex min-w-0 flex-col gap-1 rounded-2xl border border-border-strong bg-panel-subtle p-1.5 focus-within:border-foreground">
          {mention ? <AgentMentionChip disabled={isSending} mention={mention} /> : null}
          <div className="flex min-w-0 items-end gap-2">
            {mention ? (
              <AgentMentionButton disabled={!connected || isSending} mention={mention} onStart={() => composerRef.current?.focus()} />
            ) : null}
            <textarea
              aria-activedescendant={mention?.open ? `${MENTION_LISTBOX_ID}-${mention.activeIndex}` : undefined}
              aria-autocomplete={mention?.available ? 'list' : undefined}
              aria-controls={mention?.open ? MENTION_LISTBOX_ID : undefined}
              aria-label={t("agent.ask")}
              className="block max-h-28 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-sm leading-6 outline-none placeholder:text-muted-2 [overflow-wrap:anywhere]"
              disabled={!connected || isSending}
              maxLength={4000}
              onChange={(event) => onComposerChange(event.target.value)}
              onKeyDown={(event) => {
                if (mention?.onKeyDown(event)) return;
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  onSubmit();
                }
              }}
              placeholder={tagged ? t("agents.mention.askName", { name: tagged.name }) : placeholder}
              ref={composerRef}
              rows={1}
              value={composer}
            />
            {isSending ? (
              <Button
                aria-label={t("agent.stop")}
                className="size-9 shrink-0 rounded-xl pointer-coarse:size-11"
                onClick={onStop}
                size="icon"
                variant="secondary"
              >
                <CircleStopIcon color="currentColor" size={16} strokeWidth={1.5} />
              </Button>
            ) : (
              <Button
                aria-label={t("agent.send")}
                className="size-9 shrink-0 rounded-xl pointer-coarse:size-11"
                disabled={!connected || !composer.trim()}
                onClick={() => onSubmit()}
                size="icon"
                variant="primary"
              >
                <ArrowUpIcon color="currentColor" size={16} strokeWidth={1.5} />
              </Button>
            )}
          </div>
        </div>
      </div>
      {showPicker && modelPicker ? (
        <div className="mt-1 flex min-w-0 items-center justify-between gap-2">
          <AgentModelPicker {...modelPicker} />
          <p className="min-w-0 truncate px-1 text-[10px] leading-4 text-muted">{t("agent.proposes")}</p>
        </div>
      ) : (
        <p className="mt-1.5 px-1 text-[10px] leading-4 text-muted">{t("agent.proposes")}</p>
      )}
    </footer>
  );
}
