"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, Code2Icon, PlayIcon } from "lucide-react";
import { Button } from "@/components/ui";
import type { ParamValue, RunLimits } from "@/lib/strategies";
import { getVersion, listStrategies, startRun } from "@/services/strategies-api";
import {
  FormErrors,
  Gate,
  LimitsForm,
  ParamsForm,
  RulesCardView,
  Section,
  limitErrors,
  paramErrors,
  useSignedInLoad,
} from "./parts";

export function StrategyDetail({ versionId }: { versionId: string }) {
  const router = useRouter();
  const load = useCallback(
    async (token: () => Promise<string | null>, signal: AbortSignal) => {
      const [version, list] = await Promise.all([getVersion(token, versionId, signal), listStrategies(token, signal)]);
      return { version, maxCostBudgetPct: list.maxCostBudgetPct };
    },
    [versionId],
  );
  const { data, error, loading, reload, auth } = useSignedInLoad(load);
  const [paramsDraft, setParams] = useState<Record<string, ParamValue> | null>(null);
  const [limitsDraft, setLimits] = useState<RunLimits | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const gate = <Gate auth={auth} loading={loading} error={error} hasData={!!data} onRetry={reload} />;
  if (!data)
    return <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">{gate}</div>;

  const { version, maxCostBudgetPct } = data;
  const params = paramsDraft ?? Object.fromEntries(Object.entries(version.paramsSchema).map(([k, s]) => [k, s.default]));
  const limits = limitsDraft ?? version.defaultLimits;
  const assets = version.card.assets.length ? version.card.assets : version.defaultAssets;
  const runnable = version.status !== "draft" && version.status !== "retired";
  const errors = [...paramErrors(version.paramsSchema, params), ...limitErrors(limits, maxCostBudgetPct)];

  async function start() {
    if (errors.length || !runnable) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const { id } = await startRun(auth.getAccessToken, { versionId, assets, params, limits });
      router.push(`/app/strategies/runs/${id}`);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "Could not start the run");
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <Link href="/app/strategies" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeftIcon className="size-4" aria-hidden />Strategies
      </Link>

      <Section title="Rules card">
        <RulesCardView card={version.card} costBudgetPct={limits.maxCostPctPerYear} />
      </Section>

      <Section title="Settings" aside={<span className="text-xs text-muted">Only within the ranges the strategy allows</span>}>
        <ParamsForm schema={version.paramsSchema} value={params} assets={assets} onChange={setParams} disabled={submitting} />
      </Section>

      <Section title="Your limits" aside={<span className="text-xs text-muted">Oren enforces these, not the strategy</span>}>
        <LimitsForm value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimits} disabled={submitting} />
        <p className="mt-3 text-xs text-muted">
          A sell is never blocked by a limit. Breaking the fall limits sells everything and stops the run until you set new limits.
        </p>
      </Section>

      <Section
        title="The code"
        aside={
          <Button size="sm" variant="ghost" onClick={() => setShowCode((s) => !s)} aria-expanded={showCode}>
            <Code2Icon className="size-4" aria-hidden />{showCode ? "Hide" : "Show"}
          </Button>
        }
      >
        {showCode ? (
          <pre className="max-h-[28rem] overflow-auto rounded-xl bg-panel-subtle p-3 text-xs leading-relaxed"><code>{version.source}</code></pre>
        ) : (
          <p className="text-sm text-muted">Version {version.version}. This exact code is what was checked, and what runs. It never changes; edits become new versions.</p>
        )}
      </Section>

      <div className="space-y-2 rounded-2xl border border-border bg-panel p-4 sm:p-5">
        <FormErrors errors={submitError ? [...errors, submitError] : errors} />
        {!runnable && <p className="text-sm text-warning">This version has not passed the checks, so it cannot run.</p>}
        <Button className="w-full sm:w-auto" disabled={submitting || !runnable || errors.length > 0} onClick={start} variant="primary">
          <PlayIcon className="size-4" aria-hidden />{submitting ? "Starting…" : "Start on $10,000 of paper money"}
        </Button>
        <p className="text-xs text-muted">Paper runs use real quotes and never touch your wallet. They decide once each trading day.</p>
      </div>
    </div>
  );
}
