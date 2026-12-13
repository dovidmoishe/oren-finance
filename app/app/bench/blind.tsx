"use client";
import { useBenchData } from "./bench-data";
import { useState } from "react";
import { Activity, Award, CheckCircle2, Download, ShieldCheck, TrendingUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { BlindLeaderboard } from "./blind-leaderboard";
import { DIMENSIONS, inspectionFor, rankRows, type Dimension, type ValidBlindAttempt } from "./blind-model";
import { BlindRegimes } from "./blind-regimes";
import { StrategyInspector, type StrategyInspection } from "./strategy-inspector";

const icons: Record<Dimension, typeof Award> = {
  overall: Award,
  profit: TrendingUp,
  risk: ShieldCheck,
  consistency: Activity,
  reliability: CheckCircle2,
};

export function BlindEval() {
  const { blind } = useBenchData();
  const t = useTranslations("bench");
  const [dim, setDim] = useState<Dimension>("overall");
  const [cost, setCost] = useState(blind.defaultCostIndex);
  const [openModel, setOpenModel] = useState<string>("");
  const [inspecting, setInspecting] = useState<StrategyInspection | null>(null);

  const ranked = rankRows(blind.rows, cost, dim);
  const activeDim = DIMENSIONS.find((d) => d.key === dim) ?? DIMENSIONS[0];
  const feeLabel = cost === 0 ? t("noFees") : t("tenBps");

  function openInspector(modelId: string, attempt: ValidBlindAttempt) {
    const subtitle = `${t("attemptLabel", { n: attempt.round })} · ${feeLabel}`;
    setInspecting(inspectionFor(blind, modelId, attempt, cost, subtitle));
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="text-2xl font-medium tracking-tight sm:text-3xl">{t("blindHeading")}</h2>
          <p className="mt-2 text-sm leading-6 text-muted sm:text-base">
            {t("blindIntro", {
              batches: blind.batches,
              windows: blind.windows.length,
              backtests: blind.totalBacktests,
              models: blind.rows.length,
            })}
          </p>
        </div>
        <a
          href="/bench/blind.json"
          download
          className="inline-flex items-center gap-2 rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          <Download size={14} />
          {t("blindDownload")}
        </a>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-zinc-50/80 px-4 py-3 text-sm leading-6 text-zinc-700">
          <strong className="font-medium text-zinc-950">{t("scopeTitle")}:</strong> {t("scopeExplain")}
        </div>
        <div className="rounded-2xl border border-border bg-zinc-50/80 px-4 py-3 text-sm leading-6 text-zinc-700">
          <strong className="font-medium text-zinc-950">{t("equal_weight")}:</strong> {t("equalWeightExplain")}
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("viewMode")}>
          {DIMENSIONS.map(({ key, labelKey }) => {
            const Icon = icons[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={dim === key}
                onClick={() => setDim(key)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-white px-3.5 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 aria-pressed:border-zinc-950 aria-pressed:bg-zinc-950 aria-pressed:text-white"
              >
                <Icon size={14} />
                {t(labelKey)}
              </button>
            );
          })}
        </div>

        <div className="flex rounded-full bg-zinc-100 p-1" role="group" aria-label={t("assumed")}>
          {blind.assumedCostBps.map((bps, i) => (
            <button
              key={bps}
              type="button"
              aria-pressed={cost === i}
              onClick={() => setCost(i)}
              className="cursor-pointer rounded-full px-3 py-1 text-xs! font-medium aria-pressed:bg-zinc-950 aria-pressed:text-white sm:text-sm!"
            >
              {bps === 0 ? t("noFees") : t("tenBps")}
            </button>
          ))}
        </div>
      </div>

      <p className="mt-2.5 text-xs text-muted">{t(activeDim.descKey, { batches: blind.batches })}</p>

      <BlindLeaderboard
        ranked={ranked}
        equal={blind.equalByCost[cost]}
        cash={blind.cashByCost[cost]}
        dim={dim}
        cost={cost}
        openModel={openModel}
        onToggle={(id) => setOpenModel(openModel === id ? "" : id)}
        onInspect={openInspector}
      />

      <BlindRegimes ranked={ranked} cost={cost} />

      <StrategyInspector item={inspecting} onClose={() => setInspecting(null)} />
    </>
  );
}
