"use client";

import { useEffect, useState } from "react";
import { Check as CheckIcon, Loader2 as LoaderIcon } from "lucide-react";
import { cn } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import type { MessageKey } from "@/i18n/keys";
import type { DraftStep, StrategyDraftView } from "@/lib/strategy-drafts";

type StageState = "done" | "active" | "waiting";

const STAGES: { id: "write" | "test" | "save"; label: MessageKey }[] = [
  { id: "write", label: "artifacts.strategyDraft.stage.write" },
  { id: "test", label: "artifacts.strategyDraft.stage.test" },
  { id: "save", label: "artifacts.strategyDraft.stage.save" },
];

/** Which stage the author is on; fixing a failed draft happens inside the test stage. */
const STAGE_INDEX: Record<DraftStep, number> = {
  queued: -1,
  writing: 0,
  testing: 1,
  fixing: 1,
  saving: 2,
  done: 2,
};

export function stageStates(step: DraftStep): StageState[] {
  const at = STAGE_INDEX[step];
  return STAGES.map((_, i) =>
    i < at ? "done" : i === at ? "active" : "waiting",
  );
}

/** Seconds since `since`, ticking once a second while shown. */
function useElapsedSeconds(since: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const start = since ? Date.parse(since) : Number.NaN;
  return Number.isFinite(start)
    ? Math.max(0, Math.floor((now - start) / 1000))
    : null;
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * A strategy being written: the three stages with the current one spelled out,
 * how long it has run, and the idea it is working from. No percentage: the
 * author may need several drafts, so any bar would be made up.
 */
export function StrategyDraftProgress({
  thesis,
  view,
}: {
  thesis: string;
  view: StrategyDraftView | null;
}) {
  const { t } = useI18n();
  const step = view?.progress?.step ?? "queued";
  const draft = Math.max(1, view?.progress?.draft ?? 1);
  const elapsed = useElapsedSeconds(view?.createdAt);
  const states = stageStates(step);
  const detail: Partial<Record<DraftStep, string>> = {
    testing: t("artifacts.strategyDraft.detail.testing", { draft }),
    fixing: t("artifacts.strategyDraft.detail.fixing", { draft }),
  };
  const assets = view?.assets ?? [];

  return (
    <div aria-busy="true" className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px] font-semibold tracking-tight" role="status">
          {step === "queued"
            ? t("artifacts.strategyDraft.step.queued")
            : t("artifacts.strategyDraft.drafting")}
        </p>
        {elapsed !== null ? (
          <span
            aria-label={t("artifacts.strategyDraft.elapsed", {
              time: clock(elapsed),
            })}
            className="shrink-0 font-mono text-xs text-muted tabular-nums"
          >
            {clock(elapsed)}
          </span>
        ) : null}
      </div>

      <ol className="relative space-y-3">
        {STAGES.map((stage, i) => {
          const state = states[i];
          return (
            <li className="relative flex gap-3" key={stage.id}>
              {i < STAGES.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-6 bottom-[-0.75rem] left-[9px] w-px",
                    state === "done" ? "bg-foreground/25" : "bg-border",
                  )}
                />
              ) : null}
              <StageMark state={state} />
              <div className="min-w-0 pt-px">
                <p
                  className={cn(
                    "text-sm leading-5",
                    state === "active" && "font-medium text-foreground",
                    state === "done" && "text-foreground/80",
                    state === "waiting" && "text-muted",
                  )}
                >
                  {t(stage.label)}
                  <span className="sr-only">
                    {" "}
                    {t(`artifacts.strategyDraft.stageState.${state}`)}
                  </span>
                </p>
                {state === "active" && detail[step] ? (
                  <p className="mt-0.5 text-xs leading-4 text-muted">
                    {detail[step]}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="rounded-[13px] bg-panel-subtle px-3 py-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
          {t("artifacts.strategyDraft.yourIdea")}
        </p>
        <p className="mt-1 line-clamp-3 text-sm [overflow-wrap:anywhere]">
          {thesis}
        </p>
        {assets.length ? (
          <ul className="mt-2 flex flex-wrap gap-1">
            {assets.map((asset) => (
              <li
                className="rounded-full border border-border bg-panel px-2 py-px font-mono text-[11px] leading-4 text-muted"
                key={asset}
              >
                {asset}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <p className="text-xs leading-5 text-muted">
        {t("artifacts.strategyDraft.timing")}
      </p>
    </div>
  );
}

function StageMark({ state }: { state: StageState }) {
  if (state === "done")
    return (
      <span className="relative flex size-[19px] shrink-0 items-center justify-center rounded-full bg-foreground text-background">
        <CheckIcon aria-hidden="true" size={12} strokeWidth={2.5} />
      </span>
    );
  if (state === "active")
    return (
      <span className="relative flex size-[19px] shrink-0 items-center justify-center rounded-full bg-accent-lavender text-foreground">
        <LoaderIcon
          aria-hidden="true"
          className="animate-spin motion-reduce:animate-none"
          size={12}
          strokeWidth={2.25}
        />
      </span>
    );
  return (
    <span className="relative flex size-[19px] shrink-0 items-center justify-center rounded-full border border-border bg-panel" />
  );
}
