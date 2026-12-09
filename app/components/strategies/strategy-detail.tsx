"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, Code2Icon, PlayIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button } from "@/components/ui";
import { useStartStrategyRun, useStrategiesQuery, useStrategyVersionQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { formatUsd, type ParamValue, type RunLimits } from "@/lib/strategies";
import {
  FormErrors,
  Gate,
  LimitsForm,
  ParamsForm,
  RulesCardView,
  Section,
  limitErrors,
  paramErrors,
} from "./parts";
import { TestLauncher } from "./test-launcher";

/** Paper runs start with this much test money. */
const PAPER_STARTING_USD = 10_000;

/**
 * A version's rules card, settings, two-week test and paper-run start.
 * `initialParams` and `initialAssets` come from a test's "Start on paper",
 * so the run starts from the settings that were tested.
 */
export function StrategyDetail({ versionId, initialParams = null, initialAssets = null }: {
  versionId: string;
  initialParams?: Record<string, ParamValue> | null;
  initialAssets?: string[] | null;
}) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const versionQuery = useStrategyVersionQuery(userId, versionId, auth.getAccessToken);
  const strategies = useStrategiesQuery(userId, auth.getAccessToken);
  const start = useStartStrategyRun(userId, auth.getAccessToken);
  const [paramsDraft, setParams] = useState<Record<string, ParamValue> | null>(initialParams);
  const [limitsDraft, setLimits] = useState<RunLimits | null>(null);
  const [showCode, setShowCode] = useState(false);
  // Stays on after a successful start, while the page moves to the new run.
  const [started, setStarted] = useState(false);

  const version = versionQuery.data;
  const maxCostBudgetPct = strategies.data?.maxCostBudgetPct;
  if (!version || maxCostBudgetPct === undefined) {
    const error = versionQuery.error ?? strategies.error;
    const reload = () => {
      void versionQuery.refetch();
      void strategies.refetch();
    };
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        <Gate auth={auth} loading={versionQuery.isPending || strategies.isPending} error={error?.message} hasData={false} onRetry={reload} />
      </div>
    );
  }

  const submitting = start.isPending || started;
  const submitError = start.error ? start.error.message || t("strategies.detail.startFailed") : null;
  const params = { ...Object.fromEntries(Object.entries(version.paramsSchema).map(([k, s]) => [k, s.default])), ...paramsDraft };
  const assets = initialAssets?.length ? initialAssets : version.card.assets.length ? version.card.assets : version.defaultAssets;
  // Tested assets may differ from the version's defaults; the default limits follow the assets the run trades.
  const limits = limitsDraft ?? (initialAssets?.length ? { ...version.defaultLimits, allowedAssets: assets } : version.defaultLimits);
  const runnable = version.status !== "draft" && version.status !== "retired";
  const errors = [...paramErrors(version.paramsSchema, params, t), ...limitErrors(limits, maxCostBudgetPct, t)];

  function startRun() {
    if (errors.length || !runnable) return;
    start.mutate(
      { versionId, assets, params, limits },
      {
        onSuccess: ({ id }) => {
          setStarted(true);
          router.push(`/app/strategies/runs/${id}`);
        },
      },
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <Link href="/app/strategies" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeftIcon className="size-4" aria-hidden />{t("strategies.title")}
      </Link>

      <Section title={t("strategies.detail.rulesCard")}>
        <RulesCardView card={version.card} costBudgetPct={limits.maxCostPctPerYear} />
      </Section>

      <Section title={t("strategies.detail.settings")} aside={<span className="text-xs text-muted">{t("strategies.detail.settingsAside")}</span>}>
        <ParamsForm schema={version.paramsSchema} value={params} assets={assets} onChange={setParams} disabled={submitting} />
      </Section>

      <TestLauncher versionId={versionId} params={params} assets={assets} paramErrors={paramErrors(version.paramsSchema, params, t)} />

      <Section title={t("strategies.detail.yourLimits")} aside={<span className="text-xs text-muted">{t("strategies.detail.limitsAside")}</span>}>
        <LimitsForm value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimits} disabled={submitting} />
        <p className="mt-3 text-xs text-muted">{t("strategies.detail.sellsNeverBlocked")}</p>
      </Section>

      <Section
        title={t("strategies.detail.code")}
        aside={
          <Button size="sm" variant="ghost" onClick={() => setShowCode((s) => !s)} aria-expanded={showCode}>
            <Code2Icon className="size-4" aria-hidden />{showCode ? t("strategies.detail.hideCode") : t("strategies.detail.showCode")}
          </Button>
        }
      >
        {showCode ? (
          <pre className="max-h-[28rem] overflow-auto rounded-xl bg-panel-subtle p-3 text-xs leading-relaxed"><code>{version.source}</code></pre>
        ) : (
          <p className="text-sm text-muted">{t("strategies.detail.versionNote", { version: version.version })}</p>
        )}
      </Section>

      <div className="space-y-2 rounded-2xl border border-border bg-panel p-4 sm:p-5">
        <FormErrors errors={submitError ? [...errors, submitError] : errors} />
        {!runnable && <p className="text-sm text-warning">{t("strategies.detail.notRunnable")}</p>}
        <Button className="w-full sm:w-auto" disabled={submitting || !runnable || errors.length > 0} onClick={startRun} variant="primary">
          <PlayIcon className="size-4" aria-hidden />
          {submitting
            ? t("strategies.detail.starting")
            : t("strategies.detail.start", { amount: formatUsd(PAPER_STARTING_USD, locale) })}
        </Button>
        <p className="text-xs text-muted">{t("strategies.detail.paperNote")}</p>
      </div>
    </div>
  );
}
