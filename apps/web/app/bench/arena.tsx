"use client";
import { FeeToggle, useFees } from "./fees";
import { useBenchData } from "./bench-data";
import { useState } from "react";
import {
  QueryClientProvider,
  QueryClient,
  useQuery,
} from "@tanstack/react-query";
import { ArrowDownToLine, Code2, Radio } from "lucide-react";
import { formatUsd } from "@/lib/strategies";
import { readArena } from "@/services/bench-service";
import { useTranslations } from "next-intl";
import { names } from "./study";
import { Dot } from "./portfolio-chart";

export function Arena() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Standings />
    </QueryClientProvider>
  );
}

function Standings() {
  const { cost } = useFees();
  const { season, blind } = useBenchData();
  const t = useTranslations("bench");
  const [showJson, setShowJson] = useState(false);
  const { data, isError, isPending } = useQuery({
    queryKey: ["bench", "arena"],
    queryFn: ({ signal }) => readArena(signal, season),
    retry: false,
    refetchInterval: 300000,
  });
  const date = data?.session
    ? new Date(data.session).toISOString().slice(0, 10)
    : null;
  const entries = [
    ...season.entries,
    { id: "cash", choice: null },
    { id: "hold", choice: null },
  ];
  const isLive = Boolean(!isPending && !isError && data?.enabled);
  const frozenBlindCount = blind.rows.reduce((acc, r) => acc + r.validCount, 0);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="text-2xl font-medium tracking-tight sm:text-3xl">
            {t("live")}
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted sm:text-base">
            {t("forward")}
          </p>
        </div>
        <a
          href="/bench/season.json"
          download
          className="inline-flex items-center gap-2 rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          <ArrowDownToLine size={14} />
          {t("entries")}
        </a>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {([
          [t("paperCapital"), "$10,000"],
          [t("simFee"), <FeeToggle key="fee" />],
          [t("dailyCutoff"), "13:00 UTC"],
        ] as const).map(([k, v]) => (
          <div
            key={k}
            className="rounded-2xl border border-border bg-white px-4 py-3.5"
          >
            <div className="text-xs text-muted">{k}</div>
            <div className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-zinc-950">
              {v}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-zinc-50/80 px-4 py-3 text-sm">
        <span role="status" className="flex items-center gap-2 font-medium">
          <Radio
            size={15}
            className={isLive ? "text-emerald-600" : "text-amber-600"}
          />
          {isPending
            ? t("checking")
            : isError
              ? t("offline")
              : date
                ? t("asOf", { date })
                : data?.enabled
                  ? t("waiting")
                  : t("paused")}
        </span>
        <button
          type="button"
          onClick={() => setShowJson(!showJson)}
          className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-950"
        >
          <Code2 size={14} />
          {t("viewRuleJson")}
        </button>
      </div>

      {showJson && (
        <pre className="mt-3 max-h-72 overflow-auto rounded-2xl border border-zinc-200 bg-zinc-950 p-4 font-mono text-xs leading-5 text-zinc-100">
          <code>{JSON.stringify(season.entries, null, 2)}</code>
        </pre>
      )}

      <div className="mt-5 overflow-hidden rounded-2xl border border-border bg-white">
        <div className="grid grid-cols-[1fr_72px_92px] gap-4 border-b border-border bg-zinc-50/70 px-5 py-3 text-xs font-medium text-muted sm:grid-cols-[1fr_110px_130px]">
          <span>{t("rule")}</span>
          <span className="text-right">{t("next")}</span>
          <span className="text-right">{t("equity")}</span>
        </div>
        {entries.map(({ id, choice }) => {
          const row = data?.accounts.find((a) => a.id === id);
          const isControl = id === "cash" || id === "hold";
          return (
            <div
              key={id}
              className={`grid grid-cols-[1fr_72px_92px] items-start gap-x-4 border-b border-border px-5 py-4 text-sm tabular-nums last:border-b-0 sm:grid-cols-[1fr_110px_130px] ${
                isControl ? "bg-zinc-50/50" : ""
              }`}
            >
              <div>
                <h3 className="flex items-center gap-2 font-medium text-zinc-950">
                  {!isControl && <Dot id={id} />}
                  {names[id] ?? t(id === "cash" ? "cash" : "buy_and_hold")}
                </h3>
                <p className="mt-1 text-xs leading-5 text-muted">
                  {choice
                    ? t("trendRule", {
                        days: choice.days,
                        pct: choice.allocationPct,
                        bps: choice.thresholdBps,
                      })
                    : t(id === "cash" ? "cashRule" : "holdRule")}
                </p>
              </div>
              <span className="text-right font-medium text-zinc-800">
                {row ? `${row.target}%` : "—"}
              </span>
              <span className="text-right font-semibold text-zinc-950">
                {row ? formatUsd(cost === 0 ? row.equity : row.equityWithFees, "en-US") : "—"}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/60 p-5">
        <h3 className="text-sm font-medium text-zinc-950">
          {t("arenaCohortTitle")}
        </h3>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted">
          {t("arenaCohortDesc", { count: frozenBlindCount })}
        </p>
      </div>

      <p className="mt-5 max-w-3xl text-xs leading-6 text-muted">
        {t("forwardDetail")}
      </p>
    </>
  );
}
