"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRightIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button } from "@/components/ui";
import { useStrategyVersionQuery, type RunChange } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { playbookHref } from "@/lib/agent-routes";
import { currentDraft, type Draft } from "@/lib/agents";
import { costsLastYear, formatUsd, type ParamValue, type RunLimits, type RunView } from "@/lib/strategies";
import { AgentPriceSources, PRICE_MODE_LABEL } from "./agent-prices";
import { Disclosure, FormErrors, LimitsForm, ParamsForm, RulesCardView, Section, limitErrors, paramErrors } from "@/components/strategies/parts";

/**
 * Everything the user approved, folded away: the settings and limits (editable
 * while the agent runs), how its rules work, the code and its playbook. Limits
 * open by themselves when the agent stopped at one.
 */
export function AgentRules({ run, versionId, maxCostBudgetPct, busy, stoppedAtLimit, onChange }: {
  run: RunView;
  versionId: string;
  maxCostBudgetPct: number;
  busy: boolean;
  stoppedAtLimit: boolean;
  onChange: (change: RunChange, onDone: () => void) => void;
}) {
  const { locale, t } = useI18n();
  // Each draft remembers the values it was edited from; once the run's own
  // values change (a finding applied, a save elsewhere) it is dropped, not kept stale.
  const [paramsEdit, setParamsEdit] = useState<Draft<Record<string, ParamValue>> | null>(null);
  const [limitsEdit, setLimitsEdit] = useState<Draft<RunLimits> | null>(null);
  const paramsDraft = currentDraft(paramsEdit, run.params);
  const limitsDraft = currentDraft(limitsEdit, run.limits);
  const setParamsDraft = (value: Record<string, ParamValue> | null) => setParamsEdit(value && { from: run.params, value });
  const setLimitsDraft = (value: RunLimits | null) => setLimitsEdit(value && { from: run.limits, value });
  const ended = run.status === "ended";
  const params = paramsDraft ?? run.params;
  const limits = limitsDraft ?? run.limits;
  const paramProblems = paramsDraft ? paramErrors(run.paramsSchema, params, t) : [];
  const limitProblems = limitsDraft ? limitErrors(limits, maxCostBudgetPct, t) : [];
  const value = run.book?.lastMarkUsd ?? null;
  const starting = run.book?.startingUsd ?? 10_000;
  const changedParams = Object.entries(run.paramsSchema).filter(([k, s]) => run.params[k] !== undefined && run.params[k] !== s.default).length;

  return (
    <Section title={t("agents.rules.title")}>
      <Disclosure
        title={t("strategies.detail.settings")}
        summary={changedParams ? t("strategies.page.settingsChanged", { count: changedParams }) : t("strategies.page.settingsDefault")}
      >
        <ParamsForm schema={run.paramsSchema} value={params} assets={run.assets} onChange={setParamsDraft} disabled={busy || ended} />
        {!ended && (
          <div className="mt-3 space-y-2">
            <FormErrors errors={paramProblems} />
            <Button size="sm" variant="primary" disabled={busy || !paramsDraft || paramProblems.length > 0}
              onClick={() => onChange({ kind: "params", params }, () => setParamsDraft(null))}>{t("strategies.run.saveSettings")}</Button>
            <p className="text-xs text-muted">{t("strategies.run.settingsNext")}</p>
          </div>
        )}
      </Disclosure>

      <Disclosure
        defaultOpen={stoppedAtLimit}
        title={stoppedAtLimit ? t("strategies.run.setNewLimits") : t("strategies.detail.yourLimits")}
        summary={t("strategies.page.limitsSummary", { drop: run.limits.maxDrawdownPct, position: run.limits.maxPositionPct })}
      >
        <dl className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted">{t("strategies.run.cash")}</dt><dd className="tabular-nums">{formatUsd(run.book ? Number(run.book.cashUsdcRaw) / 1e6 : null, locale)}</dd></div>
          <div><dt className="text-xs text-muted">{t("strategies.run.peak")}</dt><dd className="tabular-nums">{formatUsd(run.book?.peakUsd, locale)}</dd></div>
          <div><dt className="text-xs text-muted">{t("strategies.run.costs")}</dt>
            <dd className="tabular-nums">
              {t("strategies.run.costsOfBudget", {
                spent: formatUsd(costsLastYear(run.book), locale),
                budget: formatUsd((run.limits.maxCostPctPerYear / 100) * (value ?? starting), locale),
              })}
            </dd></div>
        </dl>
        {ended ? (
          <ul className="space-y-1 text-sm">{run.limitLines.map((l) => <li key={l}>{l}</li>)}</ul>
        ) : (
          <>
            <LimitsForm value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimitsDraft} disabled={busy} />
            <div className="mt-3 space-y-2">
              <FormErrors errors={limitProblems} />
              <Button size="sm" variant="primary" disabled={busy || (!limitsDraft && !stoppedAtLimit) || limitProblems.length > 0}
                onClick={() => onChange({ kind: "limits", limits }, () => setLimitsDraft(null))}>{t("strategies.run.approveLimits")}</Button>
              <p className="text-xs text-muted">{stoppedAtLimit ? t("strategies.run.liftsStop") : t("strategies.detail.sellsNeverBlocked")}</p>
            </div>
          </>
        )}
      </Disclosure>

      <Disclosure title={t("strategies.run.howItWorks")} summary={run.card.summary}>
        <RulesCardView card={run.card} costBudgetPct={run.limits.maxCostPctPerYear} />
      </Disclosure>

      <Disclosure title={t("agents.prices.sources")} summary={t(PRICE_MODE_LABEL[run.priceMode])}>
        <AgentPriceSources sources={run.priceSources} />
      </Disclosure>

      <AgentCode versionId={versionId} />

      <div className="border-t border-border pt-3.5">
        <Link href={playbookHref(versionId)} className="inline-flex items-center gap-1 text-sm text-muted underline-offset-2 hover:text-foreground hover:underline">
          {t("agents.rules.playbook", { name: run.strategyName })}
          <ArrowUpRightIcon className="size-3.5" aria-hidden />
        </Link>
      </div>
    </Section>
  );
}

/** The playbook's code, read from its version. */
function AgentCode({ versionId }: { versionId: string }) {
  const { t } = useI18n();
  const auth = useOrenAuth();
  const version = useStrategyVersionQuery(auth.authenticated ? auth.userId : undefined, versionId, auth.getAccessToken);
  if (!version.data) return null;
  return (
    <Disclosure title={t("strategies.detail.code")} summary={t("strategies.page.codeSummary", { version: version.data.version })}>
      <p className="mb-2 text-xs text-muted">{t("strategies.detail.versionNote", { version: version.data.version })}</p>
      <pre className="max-h-[28rem] overflow-auto rounded-xl bg-panel-subtle p-3 text-xs leading-relaxed"><code>{version.data.source}</code></pre>
    </Disclosure>
  );
}
