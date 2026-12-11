"use client";

import Link from "next/link";
import { ArrowLeftIcon, RefreshCwIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, cn } from "@/components/ui";
import {
  useActOnFinding,
  useChangeStrategyRun,
  useRunFindingsQuery,
  useStrategiesQuery,
  useStrategyRunQuery,
  useStrategyRunsQuery,
  type RunChange,
} from "@/hooks/queries/strategies";
import { useAskOren } from "@/hooks/use-ask-oren";
import { useI18n } from "@/i18n/i18n";
import { AGENTS_HOME } from "@/lib/agent-routes";
import { agentState, isPaused } from "@/lib/agents";
import { changePct } from "@/lib/strategies";
import { Gate } from "@/components/strategies/parts";
import { RunFindings } from "@/components/strategies/run-findings";
import { AgentHeader } from "./agent-header";
import { AgentActivity, AgentNow } from "./agent-now";
import { AgentRules } from "./agent-rules";

/**
 * One agent, top to bottom: who it is and what it is worth, what needs the
 * user, what it holds now and why, everything it did, and its rules folded
 * away at the end.
 */
export function AgentPage({ runId }: { runId: string }) {
  const { t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const runQuery = useStrategyRunQuery(userId, runId, auth.getAccessToken);
  const strategies = useStrategiesQuery(userId, auth.getAccessToken);
  // The run view has no version id; the list does, for the playbook link and code.
  const runs = useStrategyRunsQuery(userId, auth.getAccessToken);
  const change = useChangeStrategyRun(userId, runId, auth.getAccessToken);
  const findings = useRunFindingsQuery(userId, runId, auth.getAccessToken);
  const findingAction = useActOnFinding(userId, runId, auth.getAccessToken);
  const ask = useAskOren();

  const run = runQuery.data;
  const maxCostBudgetPct = strategies.data?.maxCostBudgetPct;
  const reload = () => {
    void runQuery.refetch();
    void strategies.refetch();
    void findings.refetch();
  };
  if (!run || maxCostBudgetPct === undefined) {
    const error = runQuery.error ?? strategies.error;
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        <Gate auth={auth} loading={runQuery.isPending || strategies.isPending} error={error?.message} hasData={false} onRetry={reload} />
      </div>
    );
  }

  const ended = run.status === "ended";
  const busy = change.isPending;
  const versionId = runs.data?.find((r) => r.id === runId)?.versionId ?? null;
  const act = (next: RunChange, onDone?: () => void) => change.mutate(next, { onSuccess: onDone });
  const openFindings = findings.data?.length ?? 0;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <Link href={AGENTS_HOME} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeftIcon className="size-4" aria-hidden />{t("strategies.title")}
        </Link>
        <Button size="sm" variant="ghost" onClick={reload} disabled={runQuery.isFetching} aria-label={t("strategies.run.refresh")}>
          <RefreshCwIcon className={cn("size-4", runQuery.isFetching && "animate-spin motion-reduce:animate-none")} aria-hidden />
        </Button>
      </div>

      <AgentHeader
        runId={run.id}
        name={run.name}
        state={agentState(run)}
        paused={isPaused(run.holdReasons)}
        value={run.book?.lastMarkUsd ?? null}
        change={changePct(run.book?.lastMarkUsd, run.book?.startingUsd ?? 10_000)}
        busy={busy}
        canAsk={ask.canAsk}
        actionError={change.error ? change.error.message || t("strategies.run.actionFailed") : null}
        onAsk={() => ask.askAgent({ id: run.id, name: run.name })}
        onPause={() => act({ kind: "pause" })}
        onResume={() => act({ kind: "resume" })}
        onEnd={() => {
          if (window.confirm(t("strategies.run.endConfirm"))) act({ kind: "end" });
        }}
      />

      {openFindings > 0 && (
        <RunFindings
          findings={findings.data}
          loading={findings.isPending}
          busyId={findingAction.isPending ? (findingAction.variables?.findingId ?? null) : null}
          error={findingAction.error ? findingAction.error.message || t("strategies.run.actionFailed") : null}
          ended={ended}
          onAct={(findingId, action) => findingAction.mutate({ findingId, action })}
        />
      )}

      <AgentNow run={run} />
      <AgentActivity events={run.events} />
      <AgentRules
        run={run}
        versionId={versionId}
        maxCostBudgetPct={maxCostBudgetPct}
        busy={busy}
        stoppedAtLimit={run.holdReasons.some((r) => r.startsWith("Stopped at a limit"))}
        onChange={act}
      />
    </div>
  );
}
