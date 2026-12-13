"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, CheckIcon, PlayIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, cn } from "@/components/ui";
import { useStartStrategyRun, useStrategiesQuery, useStrategyVersionQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { agentHref, AGENTS_HOME } from "@/lib/agent-routes";
import { AGENT_NAME_MAX, normalizeAgentName } from "@/lib/agents";
import { TEST_FUNDS, formatUsd, type ParamValue, type PriceMode, type RunLimits, type TestWindow } from "@/lib/strategies";
import { Disclosure, FormErrors, Gate, LimitsForm, ParamsForm, Pill, limitErrors, paramErrors } from "./parts";
import { HistoryCompare, LatestHoldings } from "./strategy-history";
import { RecentTests, TestButton, TestPeriodPicker, fundsErrors, useTestLauncher, windowErrors } from "./test-launcher";

/** Agents start with this much paper money. */
const PAPER_STARTING_USD = 10_000;

const field = "w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm tabular-nums outline-none focus-visible:border-foreground/40";

/**
 * A playbook (a strategy version): what it is, then one card to start an agent
 * on it or try it on history. How it did, what it holds, its settings, limits,
 * conditions, recent tries and code sit in closed rows below.
 * `initialParams` and `initialAssets` come from a try's "Start an agent",
 * so the agent starts from the settings that were tried.
 */
export function StrategyDetail({ versionId, initialParams = null, initialAssets = null, sourceTestId, initialPriceMode = "stock" }: {
  versionId: string;
  initialParams?: Record<string, ParamValue> | null;
  sourceTestId?: string;
  initialPriceMode?: PriceMode;
  initialAssets?: string[] | null;
}) {
  const router = useRouter();
  const [priceMode, setPriceMode] = useState<PriceMode>(initialPriceMode);
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const versionQuery = useStrategyVersionQuery(userId, versionId, auth.getAccessToken);
  const strategies = useStrategiesQuery(userId, auth.getAccessToken);
  const start = useStartStrategyRun(userId, auth.getAccessToken);
  const test = useTestLauncher(versionId);
  const [paramsDraft, setParams] = useState<Record<string, ParamValue> | null>(initialParams);
  const [limitsDraft, setLimits] = useState<RunLimits | null>(null);
  const [funds, setFunds] = useState<number>(TEST_FUNDS.default);
  // Null until the user picks: the default period comes from the API.
  const [windowDraft, setTestWindow] = useState<TestWindow | null>(null);
  // Stays on after a successful start, while the page moves to the new run.
  const [started, setStarted] = useState(false);
  // Null until edited: the agent is named after the playbook by default.
  const [nameDraft, setName] = useState<string | null>(null);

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

  const { card, history } = version;
  const testPeriods = strategies.data?.testPeriods ?? null;
  const testWindow = windowDraft ?? { period: testPeriods?.defaultPeriod ?? "", from: "", to: "" };
  const submitting = start.isPending || started;
  const params = { ...Object.fromEntries(Object.entries(version.paramsSchema).map(([k, s]) => [k, s.default])), ...paramsDraft };
  const assets = initialAssets?.length ? initialAssets : card.assets.length ? card.assets : version.defaultAssets;
  // Tested assets may differ from the version's defaults; the default limits follow the assets the run trades.
  const limits = limitsDraft ?? (initialAssets?.length ? { ...version.defaultLimits, allowedAssets: assets } : version.defaultLimits);
  const runnable = version.status !== "draft" && version.status !== "retired";
  const settingErrors = paramErrors(version.paramsSchema, params, t);
  const agentName = normalizeAgentName(nameDraft ?? card.name);
  const nameErrors = agentName.length > AGENT_NAME_MAX ? [t("agents.rename.tooLong", { max: AGENT_NAME_MAX })] : [];
  const runErrors = [...settingErrors, ...nameErrors, ...limitErrors(limits, maxCostBudgetPct, t)];
  const testErrors = [
    ...settingErrors,
    ...fundsErrors(funds, t("strategies.detail.testFundsError", { min: formatUsd(TEST_FUNDS.min, locale), max: formatUsd(TEST_FUNDS.max, locale) })),
  ];
  // Shown only once both dates are in, so half-typed dates do not flash an error.
  const windowProblems = windowErrors(testWindow, t("strategies.detail.testDatesError"));
  const failures = [
    ...new Set([
      ...runErrors,
      ...testErrors,
      ...(testWindow.from && testWindow.to ? windowProblems : []),
      ...(start.error ? [start.error.message || t("strategies.detail.startFailed")] : []),
      ...(test.error ? [test.error.message || t("strategies.detail.testFailed")] : []),
    ]),
  ];
  const changedParams = Object.entries(version.paramsSchema).filter(([k, s]) => params[k] !== s.default).length;
  // The gate report behind the history and holdings ran the default settings on the card's assets.
  const testedAssets = card.assets.length ? card.assets : version.defaultAssets;
  const onTestedSetup = changedParams === 0 && sameAssets(assets, testedAssets);

  function startRun() {
    if (runErrors.length || !runnable) return;
    start.mutate(
      { versionId, assets, params, limits, priceMode, ...(sourceTestId && priceMode === initialPriceMode ? { sourceTestId } : {}), ...(agentName && agentName !== card.name ? { name: agentName } : {}) },
      {
        onSuccess: ({ id }) => {
          setStarted(true);
          router.push(agentHref(id));
        },
      },
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6 sm:px-6">
      <div className="space-y-4">
        <Link href={AGENTS_HOME} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeftIcon className="size-4" aria-hidden />{t("strategies.title")}
        </Link>
        <header>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-3xl font-medium tracking-[-0.02em]">{card.name}</h1>
            {card.gatesPassed ? (
              <Pill tone="positive"><CheckIcon className="size-3" aria-hidden />{t("strategies.card.passed")}</Pill>
            ) : (
              <Pill tone="warning">{t("strategies.card.notChecked")}</Pill>
            )}
          </div>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted">{card.summary}</p>
          <ul aria-label={t("strategies.page.assets")} className="mt-3 flex flex-wrap gap-1.5">
            {assets.map((a) => (
              <li className="rounded-full bg-panel-subtle px-2.5 py-1 text-xs font-medium" key={a}>{a}</li>
            ))}
          </ul>
        </header>

        <div className="rounded-2xl border border-border bg-panel p-4 sm:p-5">
          <label className="block" htmlFor="agent-name">
            <span className="text-xs text-muted">{t("agents.start.name")}</span>
            <input
              id="agent-name"
              className={cn(field, "mt-1")}
              disabled={submitting || !runnable}
              maxLength={AGENT_NAME_MAX + 20}
              onChange={(e) => setName(e.target.value)}
              value={nameDraft ?? card.name}
            />
          </label>
          <fieldset className="mt-4 space-y-1" disabled={submitting || test.busy || !runnable}>
            <legend className="text-xs text-muted">{t("agents.prices.sources")}</legend>
            {(["stock", "coingecko_token"] as const).map((mode) => (
              <label key={mode} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                <input type="radio" name="priceMode" checked={priceMode === mode} onChange={() => setPriceMode(mode)} className="accent-foreground" />
                {t(`agents.prices.mode.${mode}`)}
              </label>
            ))}
          </fieldset>
          <Button className="mt-3 w-full" disabled={submitting || !runnable || runErrors.length > 0} onClick={startRun} variant="primary">
            <PlayIcon className="size-4" aria-hidden />
            {submitting ? t("strategies.detail.starting") : t("strategies.detail.start", { amount: formatUsd(PAPER_STARTING_USD, locale) })}
          </Button>
          <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-start sm:justify-between">
            {testPeriods ? <TestPeriodPicker onChange={setTestWindow} periods={testPeriods.periods} value={testWindow} /> : <span />}
            <TestButton busy={test.busy} disabled={testErrors.length > 0 || windowProblems.length > 0} onClick={() => test.run({ priceMode, startingUsd: funds, params, assets }, testWindow)} />
          </div>
          <p className="mt-2.5 text-xs text-muted">{t("strategies.page.actionsNote")}</p>
          {!runnable && <p className="mt-2 text-sm text-warning">{t("strategies.detail.notRunnable")}</p>}
          {failures.length > 0 && <div className="mt-2"><FormErrors errors={failures} /></div>}
        </div>
      </div>

      <section>
        <h2 className="mb-1 text-lg">{t("strategies.page.details")}</h2>
        {history && (history.periods.length > 0 || history.latest) && (
          <div className="space-y-2 pb-2">
            <p className="text-xs text-muted">{t("strategies.page.testedSetup", { assets: testedAssets.join(", ") })}</p>
            {!onTestedSetup && (
              <p className="rounded-xl border border-warning-border bg-warning-surface px-3 py-2 text-sm text-warning" role="note">
                {t("strategies.page.notYourSetup")}
              </p>
            )}
          </div>
        )}
        <div>
          {history && history.periods.length > 0 && (
            <Disclosure title={t("strategies.page.history")} summary={t("agents.playbook.historySummary")}>
              <HistoryCompare periods={history.periods} />
            </Disclosure>
          )}
          {history?.latest && (
            <Disclosure title={t("strategies.page.holdsNow")}>
              <LatestHoldings latest={history.latest} />
            </Disclosure>
          )}
          {card.changesFromThesis.length > 0 && (
            <Disclosure title={t("strategies.card.changed")} summary={t("strategies.page.changesSummary", { count: card.changesFromThesis.length })}>
              <ul className="list-disc space-y-1.5 pl-5 text-sm">
                {card.changesFromThesis.map((c) => <li key={c}>{c}</li>)}
              </ul>
            </Disclosure>
          )}
          <Disclosure
            title={t("strategies.detail.settings")}
            summary={changedParams ? t("strategies.page.settingsChanged", { count: changedParams }) : t("strategies.page.settingsDefault")}
          >
            <p className="mb-3 text-xs text-muted">{t("strategies.detail.settingsAside")}</p>
            <ParamsForm schema={version.paramsSchema} value={params} assets={assets} onChange={setParams} disabled={submitting} />
            <label className="mt-3 block sm:w-1/2 sm:pr-1.5" htmlFor="test-funds">
              <span className="text-xs text-muted">{t("strategies.detail.testFunds")}</span>
              <div className="mt-1 flex items-center gap-2">
                <input
                  id="test-funds"
                  className={field}
                  disabled={test.busy}
                  inputMode="decimal"
                  max={TEST_FUNDS.max}
                  min={TEST_FUNDS.min}
                  step={100}
                  type="number"
                  value={Number.isFinite(funds) ? funds : ""}
                  onChange={(e) => setFunds(e.target.value === "" ? Number.NaN : Number(e.target.value))}
                />
                <span className="shrink-0 text-xs text-muted">USD</span>
              </div>
            </label>
          </Disclosure>
          <Disclosure
            title={t("strategies.detail.yourLimits")}
            summary={t("strategies.page.limitsSummary", { drop: limits.maxDrawdownPct, position: limits.maxPositionPct })}
          >
            <p className="mb-3 text-xs text-muted">{t("strategies.detail.limitsAside")}</p>
            <LimitsForm value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimits} disabled={submitting} />
            <p className="mt-3 text-xs text-muted">{t("strategies.detail.sellsNeverBlocked")}</p>
          </Disclosure>
          <Disclosure title={t("strategies.page.conditions")} summary={t("strategies.page.conditionsSummary", { count: card.checks.length })}>
            <ul className="space-y-1.5 text-sm">
              {card.checks.map((c) => <li key={c} className="flex gap-2"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground/40" />{c}</li>)}
            </ul>
            {card.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-warning">{card.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            )}
          </Disclosure>
          <RecentTestsRow versionId={versionId} />
          <Disclosure title={t("strategies.detail.code")} summary={t("strategies.page.codeSummary", { version: version.version })}>
            <p className="mb-2 text-xs text-muted">{t("strategies.detail.versionNote", { version: version.version })}</p>
            <pre className="max-h-[28rem] overflow-auto rounded-xl bg-panel-subtle p-3 text-xs leading-relaxed"><code>{version.source}</code></pre>
          </Disclosure>
        </div>
      </section>
    </div>
  );
}

function RecentTestsRow({ versionId }: { versionId: string }) {
  const { t } = useI18n();
  return (
    <Disclosure title={t("strategies.detail.recentTests")} summary={t("strategies.page.testsSummary")}>
      <RecentTests versionId={versionId} empty={<p className="text-sm text-muted">{t("strategies.page.noTests")}</p>} />
    </Disclosure>
  );
}

/** Same assets regardless of order. */
function sameAssets(a: string[], b: string[]) {
  const set = new Set(b);
  return a.length === b.length && a.every((x) => set.has(x));
}
