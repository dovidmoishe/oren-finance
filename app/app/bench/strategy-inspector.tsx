"use client";
import { useDialog } from "@/components/wrapped/use-dialog";
import { useRef, useState } from "react";
import { Check, CheckCircle2, Code2, Copy, X, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dot, money, useLabel } from "./portfolio-chart";

export type CheckTuple = [string, boolean, number | null, number | null];

export interface InspectableRegime {
  index: number;
  from: string;
  to: string;
  regimeLabel: string;
  net: number;
  drawdown: number;
  score: number;
  equalNet: number;
  equity: number[];
  equalEquity: number[];
}

export interface StrategyInspection {
  modelId: string;
  title: string;
  summary: string;
  code: string;
  hash: string;
  subtitle?: string;
  checks?: { label: string; pass: boolean; value: number | null; threshold: number | null }[];
  regimes?: InspectableRegime[];
}

function MiniCurve({
  equity,
  equalEquity,
}: {
  equity: number[];
  equalEquity: number[];
}) {
  const all = [...equity, ...equalEquity];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = Math.max(max - min, 1);
  const last = Math.max(equity.length - 1, 1);
  const path = (vals: number[]) =>
    vals
      .map(
        (v, i) =>
          `${i ? "L" : "M"}${((i * 220) / last).toFixed(1)} ${(4 + ((max - v) * 56) / span).toFixed(1)}`,
      )
      .join(" ");
  return (
    <svg
      viewBox="0 0 220 64"
      className="h-16 w-full overflow-visible"
      aria-hidden="true"
    >
      <path
        d={path(equalEquity)}
        fill="none"
        stroke="#a1a1aa"
        strokeWidth="1.4"
        strokeDasharray="4 3"
      />
      <path
        d={path(equity)}
        fill="none"
        stroke="#6d28d9"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const fmtPct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

export function StrategyInspector({
  item,
  onClose,
}: {
  item: StrategyInspection | null;
  onClose: () => void;
}) {
  return item ? <OpenInspector item={item} onClose={onClose} /> : null;
}

function OpenInspector({
  item,
  onClose,
}: {
  item: StrategyInspection;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useDialog(dialog, onClose);
  const t = useTranslations("bench");
  const label = useLabel();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(item.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-muted">
              <Dot id={item.modelId} />
              <span className="font-medium text-zinc-700">
                {label(item.modelId)}
              </span>
              {item.subtitle && <span>· {item.subtitle}</span>}
              <span className="font-mono text-[11px] text-zinc-400">
                {item.hash.slice(0, 10)}
              </span>
            </div>
            <h3 className="mt-1 text-lg font-medium tracking-tight text-zinc-950">
              {item.title}
            </h3>
            {item.summary && (
              <p className="mt-1 text-sm leading-6 text-muted">{item.summary}</p>
            )}
          </div>
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            aria-label={t("close")}
            className="shrink-0 cursor-pointer rounded-full p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-5 sm:px-6">
          {item.regimes && item.regimes.length > 0 && (
            <div className="mb-6">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h4 className="text-sm font-medium text-zinc-900">
                  {t("regimeReplayTitle")}
                </h4>
                <span className="text-xs text-muted">
                  {t("curveLegend")}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {item.regimes.map((r) => (
                  <div
                    key={r.index}
                    className="rounded-xl border border-border bg-zinc-50/70 p-3.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-900">
                        {r.regimeLabel}
                      </span>
                      <span className="text-muted">
                        {r.from.slice(5)} → {r.to.slice(5)}
                      </span>
                    </div>
                    <div className="my-2">
                      <MiniCurve
                        equity={r.equity}
                        equalEquity={r.equalEquity}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span
                        className={
                          r.net >= 0
                            ? "font-medium text-emerald-700"
                            : "font-medium text-rose-700"
                        }
                      >
                        {fmtPct(r.net)} ({money(r.equity[r.equity.length - 1])})
                      </span>
                      <span className="text-muted">
                        {t("regimeSummary", {
                          drawdown: `-${r.drawdown.toFixed(1)}%`,
                          equal: fmtPct(r.equalNet),
                        })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {item.checks && item.checks.length > 0 && (
            <div className="mb-6">
              <h4 className="mb-2.5 text-sm font-medium text-zinc-900">
                {t("ruleChecks")}
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {item.checks.map((c, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2 font-medium text-zinc-800">
                      {c.pass ? (
                        <CheckCircle2
                          size={14}
                          className="shrink-0 text-emerald-600"
                        />
                      ) : (
                        <XCircle
                          size={14}
                          className="shrink-0 text-amber-600"
                        />
                      )}
                      {c.label}
                    </span>
                    <span className="shrink-0 font-mono text-muted tabular-nums">
                      {c.value == null ? "—" : c.value}
                      {c.threshold == null ? "" : ` / ${c.threshold}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-sm font-medium text-zinc-900">
                <Code2 size={15} className="text-zinc-500" />
                {t("strategyCode")}
              </h4>
              <button
                type="button"
                onClick={handleCopy}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? t("copied") : t("copyCode")}
              </button>
            </div>
            <pre className="max-h-[44vh] overflow-auto rounded-xl border border-zinc-200 bg-zinc-950 p-4 font-mono text-xs leading-5 text-zinc-100">
              <code>{item.code}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
