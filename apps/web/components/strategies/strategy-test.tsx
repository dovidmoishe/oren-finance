"use client";

import Link from "next/link";
import { AlertTriangleIcon, ArrowLeftIcon, LoaderCircleIcon, PlayIcon, SparklesIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, formatDate } from "@/components/ui";
import { useStrategyTestQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { priceEvidence } from "@/lib/price-evidence";
import { PLAY_LABEL, encodeTestParams, formatUsd, type StrategyTestView, type TestPlayKind } from "@/lib/strategies";
import { AGENTS_HOME, playbookHref } from "@/lib/agent-routes";
import { Gate, Pill, Section } from "./parts";
import { PriceEvidence, SessionCloses } from "./price-evidence";
import { TestChart } from "./test-chart";

const PLAY_TONE: Record<TestPlayKind, "positive" | "negative" | "warning" | "muted"> = {
  buy: "positive",
  sell: "positive",
  skip: "warning",
  hold: "muted",
  error: "negative",
};

/** A two-week test: progress while it runs, then the summary, the chart, every play and its sources. */
export function StrategyTest({ testId }: { testId: string }) {
  const { t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const query = useStrategyTestQuery(userId, testId, auth.getAccessToken);
  const test = query.data;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <Link href={test ? playbookHref(test.versionId) : AGENTS_HOME} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeftIcon className="size-4" aria-hidden />{t("strategies.title")}
      </Link>
      {!test ? (
        <Gate auth={auth} loading={query.isPending} error={query.error?.message} hasData={false} onRetry={() => void query.refetch()} />
      ) : (
        <TestBody test={test} />
      )}
    </div>
  );
}

function TestBody({ test }: { test: StrategyTestView }) {
  const { locale, t } = useI18n();
  const usd = (v: number) => formatUsd(v, locale);
  const date = (d: string | null) => formatDate(d ?? undefined, locale, "UTC", "—");

  if (test.status === "running")
    return (
      <Section title={t("strategies.test.title")}>
        <div className="flex items-start gap-3" role="status" aria-live="polite">
          <LoaderCircleIcon className="mt-0.5 size-5 shrink-0 animate-spin text-muted motion-reduce:animate-none" aria-hidden />
          <div>
            <p className="font-medium">{t("strategies.test.running")}</p>
            <p className="mt-1 text-sm text-muted">{t("strategies.test.runningNote")}</p>
          </div>
        </div>
      </Section>
    );

  const r = test.result;
  if (test.status === "failed" || !r)
    return (
      <Section title={t("strategies.test.title")}>
        <p className="flex items-start gap-2 text-sm text-error" role="alert">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span><span className="font-medium">{t("strategies.test.failed")}</span>{test.error ? `: ${test.error}` : ""}</span>
        </p>
        <Link href={playbookHref(test.versionId)} className="mt-3 inline-block text-sm underline underline-offset-2">{t("strategies.test.testAgain")}</Link>
      </Section>
    );

  const points = [
    { label: date(r.window.from), rules: r.startingUsd, hold: r.startingUsd },
    ...r.days.map((d) => ({ label: date(d.session), rules: d.equityUsd, hold: d.buyAndHoldUsd })),
  ];
  const roundTrip = Object.values(r.roundTripBps)[0] ?? 0;
  const tokenPrices = r.sources.length > 0 && r.sources.every((s) => s.source === "coingecko" && s.priceMode !== "stock");
  const startHref = playbookHref(test.versionId, `params=${encodeURIComponent(encodeTestParams(r.params))}&assets=${encodeURIComponent(r.assets.join(","))}&sourceTestId=${encodeURIComponent(test.id)}${tokenPrices ? "&priceMode=coingecko_token" : ""}`);

  return (
    <>
      <Section title={t("strategies.test.summary")} aside={<Pill>{t("strategies.test.title")}</Pill>}>
        <p className="text-xs text-muted">
          {t("strategies.test.window", { from: date(r.window.from), to: date(r.window.to), sessions: r.window.sessions, funds: usd(r.startingUsd) })}
        </p>
        <p className="mt-3 leading-relaxed">{test.summary}</p>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
          <SparklesIcon className="size-3.5" aria-hidden />
          {test.summaryModel && test.summaryModel !== "template"
            ? t("strategies.test.summaryBy", { model: test.summaryModel.replace(/^.*\//, "") })
            : t("strategies.test.summaryTemplate")}
        </p>
        <p className="mt-1 text-xs text-muted">{t("strategies.test.notPrediction")}</p>
      </Section>

      <Section title={t("strategies.test.chart")}>
        <TestChart
          points={points}
          format={usd}
          labels={{
            rules: t("strategies.test.rulesLine", { value: usd(r.endUsd) }),
            hold: t("strategies.test.holdLine", { assets: r.assets.join(", "), value: usd(r.buyAndHoldEndUsd) }),
          }}
        />
        <p className="mt-3 text-xs text-muted tabular-nums">
          {t("strategies.test.trades", { fills: r.fills, skips: r.skips, cost: usd(r.costUsd) })}
        </p>
        <p className="mt-1 text-xs text-muted">
          {t("strategies.test.costModel", { pct: (roundTrip / 100).toFixed(2), fee: usd(r.feeUsd) })}
        </p>
      </Section>

      <Section title={t("strategies.test.timeline")}>
        <ol className="space-y-4">
          {r.days.map((d) => (
            <li key={d.session} className="grid gap-1 sm:grid-cols-[6.5rem_1fr] sm:gap-3">
              <div className="text-xs text-muted tabular-nums sm:pt-0.5">
                <div className="font-medium text-foreground">{date(d.session)}</div>
                <div>{usd(d.equityUsd)}</div>
              </div>
              <div className="min-w-0 space-y-2">
                <ul className="space-y-2">
                  {d.plays.map((p, i) => (
                    <li key={i} className="flex flex-wrap items-start gap-2 text-sm">
                      <Pill tone={PLAY_TONE[p.kind]}>{t(PLAY_LABEL[p.kind])}</Pill>
                      <span className="min-w-0 flex-1">{p.explanation}</span>
                    </li>
                  ))}
                </ul>
                <SessionCloses closes={d.closes} />
              </div>
            </li>
          ))}
        </ol>
      </Section>

      <Section title={t("strategies.evidence.title")}>
        <PriceEvidence rows={priceEvidence(r)} />
      </Section>

      {r.warnings.length > 0 && (
        <Section title={t("strategies.test.notes")}>
          <ul className="space-y-1">
            {r.warnings.map((w) => (
              <li key={w} className="flex gap-2 text-xs text-warning"><AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />{w}</li>
            ))}
          </ul>
        </Section>
      )}

      <div className="flex flex-wrap gap-2">
        <Button href={startHref} variant="primary">
          <PlayIcon className="size-4" aria-hidden />{t("strategies.test.startOnPaper")}
        </Button>
      </div>
    </>
  );
}
