"use client";

import Link from "next/link";
import { MessageCircleIcon } from "lucide-react";
import { Button, cn } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { agentHref } from "@/lib/agent-routes";
import { AGENT_STATE_LABEL, agentLine, agentState, type RunSummary } from "@/lib/agents";
import { changePct, formatUsd, signedPct } from "@/lib/strategies";
import { Pill } from "@/components/strategies/parts";
import { AgentAvatar } from "./agent-avatar";

/**
 * One agent on the agents home: who it is, its paper value, what it did last
 * (its recorded explanation, verbatim) and whether it needs the user. The
 * card opens the agent; Ask opens chat with it tagged.
 */
export function AgentCard({ run, onAsk, canAsk }: { run: RunSummary; onAsk: () => void; canAsk: boolean }) {
  const { locale, t } = useI18n();
  const state = agentState(run);
  const change = changePct(run.valueUsd, run.startingUsd);
  const line = agentLine(run) ?? t("agents.card.waiting");
  return (
    <li className="relative flex items-start gap-3 rounded-2xl border border-border bg-panel p-4 transition-colors hover:bg-panel-subtle focus-within:ring-2 focus-within:ring-foreground/20">
      <AgentAvatar name={run.name} state={state} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* The link covers the card; the Ask button sits above it. */}
          <Link href={agentHref(run.id)} className="font-medium after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">
            {run.name}
          </Link>
          <span className="text-xs text-muted">{t(AGENT_STATE_LABEL[state])}</span>
          <Pill>{t("agents.paperMoney")}</Pill>
          {run.openFindings > 0 && <Pill tone="warning">{t("agents.card.needsYou", { count: run.openFindings })}</Pill>}
        </div>
        <p className="mt-1 truncate text-sm text-muted">{line}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <div className="text-right tabular-nums">
          <div className="text-sm font-medium">{formatUsd(run.valueUsd, locale)}</div>
          <div className={cn("text-xs", change === null ? "text-muted" : change >= 0 ? "text-success" : "text-error")}>
            {change === null ? "—" : t("agents.card.sinceStart", { change: signedPct(change) })}
          </div>
        </div>
        {run.status !== "ended" && (
          <Button className="relative z-10" disabled={!canAsk} onClick={onAsk} size="sm" variant="ghost" aria-label={t("agents.askName", { name: run.name })}>
            <MessageCircleIcon className="size-4" aria-hidden />{t("agents.card.ask")}
          </Button>
        )}
      </div>
    </li>
  );
}
