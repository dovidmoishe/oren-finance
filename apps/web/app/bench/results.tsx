"use client";
import { FeeProvider } from "./fees";
import type { Evidence } from "./evidence";
import { BenchData, useBenchData } from "./bench-data";
import { useState } from "react";
import Image from "next/image";
import { control } from "./control";
import { Compare, Method } from "./comparison";
import { Arena } from "./arena";
import { BlindEval } from "./blind";
import { ChevronRight } from "lucide-react";
import { ModelMark } from "@/components/agent/model-mark";
import { stats, names, suites, usd } from "./study";
import { useTranslations } from "next-intl";
import { Replay } from "./replay";
import { History } from "./history";

const tabs = ["blindTab", "replay", "arena", "results", "method"] as const;
type Group = ReturnType<typeof stats>["groups"][number];

function Marks({ group }: { group: Group }) {
  const t = useTranslations("bench");
  return (
    <div className="flex gap-[3px]">
      {group.rows.map((r) => {
        const label =
          t("round", { n: r.attempt }) +
          " · " +
          t(r.pass ? "key" : r.error ? "error" : "miss") +
          " · " +
          (r.ms / 1000).toFixed(1) +
          "s";
        return (
          <span
            key={r.attempt}
            title={label}
            aria-label={label}
            role="img"
            className={
              "h-4 w-[6px] rounded-[2px] " +
              (r.pass
                ? "bg-[#7961d5]"
                : r.error
                  ? "bg-zinc-300"
                  : "bg-amber-500")
            }
          />
        );
      })}
    </div>
  );
}

function Identity({ id }: { id: string }) {
  const { study } = useBenchData();
  const provider = study.models.find((m) => m.gatewayModel === id)?.provider;
  return (
    <span className="flex items-center gap-2.5 text-left text-sm font-medium sm:text-base">
      {provider === "openai" || provider === "anthropic" ? (
        <ModelMark provider={provider} className="size-6" />
      ) : provider === "xai" ? (
        <Image src="/integrations/grok-bot.svg" alt="" width={24} height={24} />
      ) : null}
      {names[id] ?? id}
    </span>
  );
}

function Details({ id, filter }: { id: string; filter: string }) {
  const { study } = useBenchData();
  const t = useTranslations("bench");
  const { groups, critical, cost, passed } = stats(study, id, filter);
  const gateway = study.models.find((m) => m.gatewayModel === id)?.gateway;
  const origin =
    gateway === "xai" ? "xAI" : gateway === "google" ? "Google" : "Cencori";
  return (
    <div className="border-t border-border bg-[#f8f7fc] p-4 sm:px-7">
      <div className="flex flex-wrap gap-5 border-b border-black/10 pb-3 text-sm">
        {[
          [t("origin"), origin],
          [t("costPass"), usd(cost === null || !passed ? null : cost / passed)],
          [t("critical"), critical],
        ].map(([label, value]) => (
          <span key={label}>
            <span className="text-muted">{label}</span> {value}
          </span>
        ))}
      </div>
      {id === "gemini-4-neon" && (!filter || filter === "StrategyBench") && (
        <p className="mt-3 text-sm">{t("neonLimit")}</p>
      )}
      {groups.map((group) => (
        <details
          key={group.suite}
          className="group border-b border-black/5 last:border-none"
        >
          <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto_auto] items-center gap-2 py-3 marker:hidden sm:grid-cols-[165px_1fr_auto_auto]">
            <span className="flex items-center gap-1 text-sm font-medium">
              <ChevronRight
                className="shrink-0 group-open:rotate-90"
                size={14}
              />
              {group.suite}
            </span>
            <span className="col-span-3 row-start-2 text-sm text-muted sm:col-span-1 sm:row-auto">
              {t(group.suite)}
            </span>
            <Marks group={group} />
            <span className="text-sm tabular-nums">
              {group.rows.filter((r) => r.pass).length}/5
            </span>
          </summary>
          <p className="mb-3 max-w-2xl text-sm leading-6 text-muted">
            {t(`rubrics.${group.suite}`)}
          </p>
          <div className="mb-4 rounded-xl bg-white px-3">
            {group.rows.map((r) => (
              <div
                key={r.attempt}
                className="grid grid-cols-[auto_1fr_auto_auto] gap-3 border-b border-border py-3 text-xs tabular-nums last:border-none"
              >
                <span className="text-muted">#{r.attempt}</span>
                <span>
                  {t(r.pass ? "key" : r.error ? "error" : "miss")}
                  {r.critical ? " · " + t("critical") : ""}
                  {r.error
                    ? " · " +
                      (r.error === "incomplete" && id === "gemini-4-neon"
                        ? t("cutOff")
                        : r.ms >= study.protocol.timeoutMs
                          ? t("deadline")
                          : r.error.replaceAll("_", " "))
                    : ""}
                </span>
                <span>{(r.ms / 1000).toFixed(1)}s</span>
                <span>{usd(r.usage?.costUsd ?? null)}</span>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

function TasksSection() {
  const { study } = useBenchData();
  const t = useTranslations("bench");
  const [mode, setMode] = useState<"all" | "compare">("all");
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState("");
  const models = study.models
    .map((m) => stats(study, m.gatewayModel, filter))
    .sort((a, b) => b.passed - a.passed);
  const grid =
    "grid w-full grid-cols-[minmax(0,1fr)_auto_18px] items-center gap-2 sm:grid-cols-[1.6fr_1fr_1fr_1fr_18px] lg:grid-cols-[1.4fr_1fr_.55fr_.55fr_.7fr_.6fr_18px]";

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="text-2xl font-medium tracking-tight sm:text-3xl">
            {t("study")}
          </h2>
          <p className="mt-1.5 text-sm font-medium text-zinc-700">
            {t("taskScope", {
              models: study.models.length,
              attempts: study.trials.length,
            })}
          </p>
          <p className="mt-1.5 text-sm leading-6 text-muted">{t("taskIntro")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-full bg-zinc-100 p-1">
            {(["all", "compare"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={mode === k}
                onClick={() => setMode(k)}
                className="cursor-pointer rounded-full px-3 py-1 text-xs! font-medium aria-pressed:bg-white aria-pressed:shadow-sm sm:text-sm!"
              >
                {t(k === "all" ? "allModels" : "pair")}
              </button>
            ))}
          </div>

          {mode === "all" && (
            <select
              aria-label={t("select")}
              className={control}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">{t("overall")}</option>
              {suites.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {mode === "compare" ? (
        <div className="mt-6">
          <Compare />
        </div>
      ) : (
        <div className="mt-6">
          {filter && (
            <p className="mb-4 text-sm text-muted">
              {t(suites.find((s) => s === filter) ?? "overall")}
            </p>
          )}
          <div className="overflow-hidden rounded-2xl border border-border bg-white">
            <div
              className={
                grid +
                " border-b border-border bg-zinc-50/70 px-5 py-3 text-xs font-medium text-muted"
              }
            >
              <span>{t("model")}</span>
              <span>{t("passed")}</span>
              <span className="hidden lg:block">{t("first")}</span>
              <span className="hidden lg:block">{t("reliable")}</span>
              <span className="hidden sm:block">{t("time")}</span>
              <span className="hidden sm:block">{t("cost")}</span>
            </div>
            {models.map((m) => (
              <div key={m.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  aria-expanded={open === m.id}
                  onClick={() => setOpen(open === m.id ? "" : m.id)}
                  className={
                    grid +
                    " cursor-pointer px-5 py-4 text-left text-sm tabular-nums hover:bg-zinc-50/80"
                  }
                >
                  <Identity id={m.id} />
                  <span className="flex items-baseline gap-2">
                    <strong className="font-semibold text-zinc-950">
                      {((m.passed * 100) / m.total).toLocaleString("en", {
                        maximumFractionDigits: 1,
                      })}
                      %
                    </strong>
                    <span className="text-xs text-muted">
                      {m.passed}/{m.total}
                    </span>
                  </span>
                  <span className="hidden lg:block">
                    {m.first}/{m.groups.length}
                  </span>
                  <span className="hidden lg:block">
                    {m.all}/{m.groups.length}
                  </span>
                  <span className="hidden sm:block">
                    {m.median.toFixed(1)}s
                  </span>
                  <span className="hidden sm:block">{usd(m.cost)}</span>
                  <ChevronRight
                    className={`text-muted transition-transform ${open === m.id ? "rotate-90" : ""}`}
                    size={16}
                  />
                  <span className="col-span-full mt-1.5 flex gap-5 text-xs text-muted sm:hidden">
                    {t("time")} {m.median.toFixed(1)}s · {t("cost")}{" "}
                    {usd(m.cost)} · {t("reliable")} {m.all}/{m.groups.length}
                  </span>
                </button>
                {open === m.id && <Details id={m.id} filter={filter} />}
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted">{t("overallHint")}</p>
          <div className="mt-8 overflow-x-auto rounded-2xl border border-border bg-white p-4 sm:p-5">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-white pb-3 font-medium text-muted">
                    {t("model")}
                  </th>
                  {models[0].groups.map((g) => (
                    <th
                      key={g.suite}
                      title={t(g.suite)}
                      className="pb-3 pl-4 font-medium text-muted"
                    >
                      {g.suite.replace("Bench", "")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.id} className="border-t border-border">
                    <th className="sticky left-0 whitespace-nowrap bg-white py-3 pr-3 font-medium">
                      {names[m.id] ?? m.id}
                    </th>
                    {m.groups.map((g) => (
                      <td key={g.suite} className="py-3 pl-4">
                        <Marks group={g} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-5 text-xs text-muted">
            {(["key", "miss", "error"] as const).map((s, i) => (
              <span key={s} className="flex items-center gap-2">
                <span
                  className={
                    "size-2 rounded-sm " +
                    ["bg-[#7961d5]", "bg-amber-500", "bg-zinc-300"][i]
                  }
                />
                {t(s)}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function Bench({ data }: { data: Evidence }) {
  return (
    <BenchData.Provider value={data}>
      <FeeProvider><BenchTabs /></FeeProvider>
    </BenchData.Provider>
  );
}

function BenchTabs() {
  const { study } = useBenchData();
  const t = useTranslations("bench");
  const [tab, setTab] = useState<(typeof tabs)[number]>("blindTab");
  return (
    <>
      <nav
        aria-label={t("views")}
        className="flex gap-1.5 overflow-x-auto border-b border-border pb-3 sm:gap-2"
      >
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            aria-pressed={tab === k}
            className="shrink-0 cursor-pointer rounded-full px-3.5 py-2 text-xs! font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 aria-pressed:bg-zinc-950 aria-pressed:text-white sm:px-4 sm:text-sm!"
          >
            {t(k)}
          </button>
        ))}
      </nav>
      <section className="py-6 sm:py-8">
        {tab === "blindTab" ? (
          <BlindEval />
        ) : tab === "replay" ? (
          <History />
        ) : tab === "arena" ? (
          <Arena />
        ) : tab === "results" ? (
          <TasksSection />
        ) : (
          <>
            <Method />
            <details className="mt-8 rounded-2xl border border-border px-5 py-4">
              <summary className="cursor-pointer text-sm font-medium">
                {t("fixture")}
              </summary>
              <div className="mt-5">
                <Replay panel={study} />
              </div>
            </details>
          </>
        )}
      </section>
    </>
  );
}
