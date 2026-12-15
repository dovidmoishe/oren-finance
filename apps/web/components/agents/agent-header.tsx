"use client";

import { CheckIcon, MessageCircleIcon, PauseIcon, PencilIcon, PlayIcon, SquareIcon, XIcon } from "lucide-react";
import { Button, cn } from "@/components/ui";
import { useAgentRename } from "@/hooks/use-agent-rename";
import { useI18n } from "@/i18n/i18n";
import { AGENT_NAME_MAX, AGENT_STATE_LABEL, type AgentState } from "@/lib/agents";
import { formatUsd, signedPct } from "@/lib/strategies";
import { FormErrors, Pill } from "@/components/strategies/parts";
import { AgentAvatar } from "./agent-avatar";

export interface AgentHeaderProps {
  runId: string;
  name: string;
  state: AgentState;
  paused: boolean;
  value: number | null;
  change: number | null;
  busy: boolean;
  canAsk: boolean;
  actionError: string | null;
  onAsk: () => void;
  onPause: () => void;
  onResume: () => void;
  onEnd: () => void;
}

/** Who the agent is and what it is worth on paper, with Ask, Pause or Resume, and End. */
export function AgentHeader(props: AgentHeaderProps) {
  const { locale, t } = useI18n();
  const { name, state, value, change, busy } = props;
  const ended = state === "ended";
  return (
    <section className="rounded-2xl border border-border bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <AgentAvatar seed={props.runId} size="lg" state={state} />
        <div className="min-w-0 flex-1">
          <AgentName runId={props.runId} name={name} canRename={!ended} />
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{t(AGENT_STATE_LABEL[state])}</span>
            <Pill>{t("agents.paperMoney")}</Pill>
          </div>
        </div>
        <div className="text-right tabular-nums">
          <div className="text-2xl font-medium">{formatUsd(value, locale)}</div>
          <div className={cn("text-xs", change === null ? "text-muted" : change >= 0 ? "text-success" : "text-error")}>
            {change === null ? "—" : t("agents.card.sinceStart", { change: signedPct(change) })}
          </div>
        </div>
      </div>
      {!ended && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button disabled={!props.canAsk} onClick={props.onAsk} size="sm" variant="primary">
            <MessageCircleIcon className="size-4" aria-hidden />{t("agents.askName", { name })}
          </Button>
          {props.paused ? (
            <Button disabled={busy} onClick={props.onResume} size="sm">
              <PlayIcon className="size-4" aria-hidden />{t("strategies.run.resume")}
            </Button>
          ) : (
            <Button disabled={busy} onClick={props.onPause} size="sm">
              <PauseIcon className="size-4" aria-hidden />{t("strategies.run.pause")}
            </Button>
          )}
          <Button disabled={busy} onClick={props.onEnd} size="sm" variant="ghost">
            <SquareIcon className="size-4" aria-hidden />{t("strategies.run.end")}
          </Button>
        </div>
      )}
      {props.actionError && <div className="mt-3"><FormErrors errors={[props.actionError]} /></div>}
    </section>
  );
}

/** The name as a heading, or an inline field while renaming. */
function AgentName({ runId, name, canRename }: { runId: string; name: string; canRename: boolean }) {
  const { t } = useI18n();
  const rename = useAgentRename(runId, name);
  if (!rename.editing)
    return (
      <div className="flex min-w-0 items-center gap-1">
        <h1 className="truncate font-display text-2xl font-medium">{name}</h1>
        {canRename && (
          <Button aria-label={t("agents.rename.start")} onClick={rename.start} size="icon" title={t("agents.rename.start")} variant="ghost">
            <PencilIcon className="size-4" aria-hidden />
          </Button>
        )}
      </div>
    );
  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        rename.save();
      }}
    >
      <div className="flex items-center gap-1">
        <input
          aria-label={t("agents.rename.label")}
          autoFocus
          className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-panel-subtle px-3 font-display text-lg outline-none focus-visible:border-foreground/40"
          disabled={rename.busy}
          maxLength={AGENT_NAME_MAX + 20}
          onChange={(event) => rename.setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") rename.cancel();
          }}
          value={rename.draft}
        />
        <Button aria-label={t("agents.rename.save")} disabled={rename.busy} size="icon" title={t("agents.rename.save")} type="submit" variant="primary">
          <CheckIcon className="size-4" aria-hidden />
        </Button>
        <Button aria-label={t("agents.rename.cancel")} disabled={rename.busy} onClick={rename.cancel} size="icon" title={t("agents.rename.cancel")} variant="ghost">
          <XIcon className="size-4" aria-hidden />
        </Button>
      </div>
      <p className="text-[11px] text-muted">{t("agents.rename.hint")}</p>
      {rename.error && <FormErrors errors={[rename.error]} />}
    </form>
  );
}
