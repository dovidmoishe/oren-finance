import { useBenchData } from "./bench-data";
import { Code2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  classifyAttempt,
  fmtDrawdown,
  fmtSigned,
  tone,
  type BlindMetrics,
  type BlindRow,
  type FailedBlindAttempt,
  type ValidBlindAttempt,
} from "./blind-model";

/** The expanded panel under a model row: spread figures and one card per attempt. */
export function BlindAttempts({
  row,
  metrics,
  cost,
  onInspect,
}: {
  row: BlindRow;
  metrics: BlindMetrics;
  cost: number;
  onInspect: (attempt: ValidBlindAttempt) => void;
}) {
  const t = useTranslations("bench");
  return (
    <div className="border-t border-border bg-zinc-50/70 px-4 py-4 sm:px-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>{t("inspectStrategies", { count: row.attempts.length })}</span>
        <div className="flex flex-wrap gap-4 tabular-nums">
          <span>
            {t("worstDrawdown")}:{" "}
            <strong className="text-zinc-900">{fmtDrawdown(metrics.worstDrawdown)}</strong>
          </span>
          <span>
            {t("scoreSpread")}:{" "}
            <strong className="text-zinc-900">
              {metrics.scoreSpread == null ? "—" : t("points", { value: metrics.scoreSpread.toFixed(2) })}
            </strong>
          </span>
        </div>
      </div>
      <div className="grid gap-2.5">
        {row.attempts.map((item) => {
          const view = classifyAttempt(item);
          return view.kind === "failed" ? (
            <FailedAttempt key={view.attempt.round} attempt={view.attempt} />
          ) : (
            <ScoredAttempt
              key={view.attempt.round}
              attempt={view.attempt}
              cost={cost}
              onInspect={() => onInspect(view.attempt)}
            />
          );
        })}
      </div>
    </div>
  );
}

function FailedAttempt({ attempt }: { attempt: FailedBlindAttempt }) {
  const t = useTranslations("bench");
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-zinc-300 bg-white/70 px-4 py-3 text-xs text-muted">
      <span>
        {t("attemptLabel", { n: attempt.round })}
        {attempt.title ? ` · ${attempt.title}` : ""}
      </span>
      <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
        {t("failedAttempt", { reason: attempt.failure })}
      </span>
    </div>
  );
}

function ScoredAttempt({
  attempt,
  cost,
  onInspect,
}: {
  attempt: ValidBlindAttempt;
  cost: number;
  onInspect: () => void;
}) {
  const t = useTranslations("bench");
  const { blind } = useBenchData();
  const ac = attempt.byCost[cost];
  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-white px-4 py-3.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted">#{attempt.round}</span>
          <span className="font-medium text-zinc-950">{attempt.title}</span>
        </div>
        <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">{attempt.summary}</p>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] tabular-nums">
          {ac.results.map((res, wi) => (
            <span
              key={wi}
              className={`rounded-md px-2 py-0.5 ${
                res.net > 0 ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
              }`}
            >
              {blind.windows[wi].regimeLabel}: {fmtSigned(res.net)}
            </span>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-4 border-t border-border pt-2.5 sm:border-t-0 sm:pt-0">
        <div className="text-right text-xs tabular-nums">
          <div className={`font-semibold ${tone(ac.score)}`}>
            {t("attemptScore", { score: fmtSigned(ac.score, "") })}
          </div>
          <div className="text-muted">
            {t("attemptNet", { net: fmtSigned(ac.net), drawdown: fmtDrawdown(ac.drawdown, 1) })}
          </div>
        </div>
        <button
          type="button"
          onClick={onInspect}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
        >
          <Code2 size={13} />
          {t("inspectStrategy")}
        </button>
      </div>
    </div>
  );
}
