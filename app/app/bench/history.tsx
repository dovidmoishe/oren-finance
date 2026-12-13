"use client";
import { useBenchData } from "./bench-data";
import { useState, useEffect } from "react";
import { Pause, Play, RotateCcw, Download } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Headline,
  RunDetails,
  SessionSnapshot,
  checksForDay,
} from "./scorecard";
import { control } from "./control";
import {
  PortfolioChart,
  Dot,
  useLabel,
  dateLabel,
  percent,
} from "./portfolio-chart";
import {
  StrategyInspector,
  type CheckTuple,
  type StrategyInspection,
} from "./strategy-inspector";

export function History() {
  const [annual, setAnnual] = useState(true);
  return (
    <ReplayWindow key={String(annual)} annual={annual} change={setAnnual} />
  );
}

function ReplayWindow({
  annual,
  change,
}: {
  annual: boolean;
  change: (value: boolean) => void;
}) {
  const t = useTranslations("bench");
  const label = useLabel();
  const { year, history: original } = useBenchData();
  const data = annual ? year : original;
  const { entries, dates, symbols, equal, assumedCostBps } = data;
  const last = dates.length - 1;
  const [pair, setPair] = useState(["gemini-4-neon", "gpt-6-astra"]);
  const [two, setTwo] = useState(false);
  const [day, setDay] = useState(last);
  const [cost, setCost] = useState(0);
  const [pin, setPin] = useState("");
  const [hover, setHover] = useState("");
  const [playing, setPlaying] = useState(false);
  const [inspecting, setInspecting] = useState<StrategyInspection | null>(null);
  const active = playing && day < last;

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setDay(day + 1), 95);
    return () => clearTimeout(timer);
  }, [active, day]);

  function seek(i: number) {
    setDay(i);
    setPlaying(false);
  }

  const selected = entries.filter((e) => !two || pair.includes(e.id));
  const reference = { id: "equal", runs: equal };
  const lines = [...selected, reference];
  const focus = hover || pin;
  const ordered = lines
    .slice()
    .sort((a, b) => b.runs[cost][day][0] - a.runs[cost][day][0]);
  const ranked = ordered.filter((e) => e.id !== "equal");
  const current = ordered.find((e) => e.id === focus) ?? ranked[0];
  const currentEntry = entries.find((e) => e.id === current.id);
  const currentChecks = checksForDay(
    currentEntry?.checks as { d: number; c: CheckTuple[] }[] | undefined,
    day,
  );
  const date = dateLabel(dates[day]);

  function inspectEntry(entry: (typeof entries)[number]) {
    const ch = checksForDay(
      entry.checks as { d: number; c: CheckTuple[] }[] | undefined,
      day,
    );
    setInspecting({
      modelId: entry.id,
      title: entry.title,
      summary: entry.summary,
      code: entry.code,
      hash: entry.hash,
      subtitle: date,
      checks: ch.map(([lbl, pass, value, threshold]) => ({
        label: lbl,
        pass,
        value,
        threshold,
      })),
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-medium tracking-tight sm:text-3xl">
            {t("growth")}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {dateLabel(dates[0])} – {dateLabel(dates[last])} ·{" "}
            {t("originMarks", { count: dates.length })} · {t("replayScopeNote")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-full bg-zinc-100 p-1">
            {(["allModels", "pair"] as const).map((k, i) => (
              <button
                key={k}
                type="button"
                aria-pressed={two === Boolean(i)}
                onClick={() => {
                  setTwo(Boolean(i));
                  setPin("");
                  setHover("");
                }}
                className="cursor-pointer rounded-full px-3 py-1 text-xs! font-medium aria-pressed:bg-white aria-pressed:shadow-sm sm:text-sm!"
              >
                {t(k)}
              </button>
            ))}
          </div>

          <div
            className="flex rounded-full bg-zinc-100 p-1"
            role="group"
            aria-label={t("assumed")}
          >
            {assumedCostBps.map((bps, i) => (
              <button
                key={bps}
                type="button"
                className="cursor-pointer rounded-full px-3 py-1 text-xs! font-medium aria-pressed:bg-zinc-950 aria-pressed:text-white sm:text-sm!"
                aria-pressed={cost === i}
                onClick={() => setCost(i)}
              >
                {bps === 0 ? t("free") : `${(bps / 100).toFixed(2)}%`}
              </button>
            ))}
          </div>

          <select
            className={control + " min-w-0 max-w-32! sm:max-w-full!"}
            aria-label={t("period")}
            value={annual ? "year" : "original"}
            onChange={(e) => change(e.target.value === "year")}
          >
            <option value="year">{t("year")}</option>
            <option value="original">{t("original")}</option>
          </select>
        </div>
      </div>

      {two && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          {pair.map((id, i) => (
            <select
              key={i}
              className={control + " min-w-0 truncate"}
              aria-label={t(i ? "right" : "left")}
              value={id}
              onChange={(e) => {
                setPair(pair.map((v, j) => (i === j ? e.target.value : v)));
                setPin("");
              }}
            >
              {entries.map((e) => (
                <option key={e.id} disabled={pair[1 - i] === e.id} value={e.id}>
                  {label(e.id)}
                </option>
              ))}
            </select>
          ))}
        </div>
      )}

      <div id="portfolio-summary" className="mt-5 scroll-mt-6">
        <Headline
          line={current}
          reference={reference}
          day={day}
          dates={dates}
          cost={cost}
        />
      </div>

      <div className="mt-4 rounded-2xl border border-border bg-white p-4 sm:p-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_270px] lg:gap-8">
          <div className="min-w-0">
            <PortfolioChart
              lines={lines}
              dates={dates}
              day={day}
              cost={cost}
              focus={focus}
              seek={seek}
            />
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                aria-label={t(active ? "pause" : "play")}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-zinc-950 text-white hover:bg-zinc-800"
                onClick={() => {
                  if (day === last) setDay(0);
                  setPlaying(!active);
                }}
              >
                {active ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <input
                type="range"
                aria-label={t("historicalSession")}
                aria-valuetext={date}
                className="min-w-0 flex-1 cursor-pointer accent-[#7150ce]"
                min={0}
                max={last}
                value={day}
                onChange={(e) => seek(+e.target.value)}
              />
              <time className="text-xs font-medium tabular-nums text-zinc-700 sm:text-sm">
                {date}
              </time>
              <button
                type="button"
                className="cursor-pointer rounded-full p-2 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                aria-label={t("restart")}
                onClick={() => seek(0)}
              >
                <RotateCcw size={15} />
              </button>
            </div>
          </div>

          <div className="border-t border-border pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div className="mb-2 flex justify-between text-xs text-muted">
              <span>{t("highlight", { date })}</span>
              <span>{t("change")}</span>
            </div>
            <div className="space-y-0.5">
              {ordered.map(({ id, runs }) => {
                const ret = runs[cost][day][0] / 10000 - 1;
                return (
                  <button
                    key={id}
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm! transition hover:bg-zinc-50 aria-pressed:bg-violet-50 aria-pressed:ring-1 aria-pressed:ring-violet-200"
                    aria-pressed={pin === id}
                    onMouseEnter={() => {
                      if (!active) setHover(id);
                    }}
                    onFocus={() => setHover(id)}
                    onBlur={() => setHover("")}
                    onMouseLeave={() => setHover("")}
                    onClick={() => {
                      setHover("");
                      setPin(pin === id ? "" : id);
                    }}
                  >
                    <Dot id={id} />
                    <span className="truncate">{label(id)}</span>
                    <span
                      className={`ml-auto font-medium tabular-nums ${
                        ret > 0
                          ? "text-emerald-700"
                          : ret < 0
                            ? "text-rose-700"
                            : "text-zinc-700"
                      }`}
                    >
                      {percent(ret)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <SessionSnapshot
          line={current}
          title={currentEntry?.title}
          day={day}
          date={date}
          cost={cost}
          symbols={symbols}
          checks={currentChecks}
          onInspectCode={
            currentEntry ? () => inspectEntry(currentEntry) : undefined
          }
        />
      </div>

      <h3 className="mt-9 text-xl font-medium tracking-tight">
        {t("rankTitle")}
      </h3>
      <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted">
        {t("rankHint")}
      </p>

      <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-white">
        <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_1fr_16px] gap-2 border-b border-border bg-zinc-50/70 px-5 py-3 text-right text-xs font-medium text-muted sm:grid lg:grid-cols-[2fr_1fr_1fr_.9fr_.85fr_.85fr_.85fr_16px]">
          <span className="text-left">{t("model")}</span>
          <span>{t("profit")}</span>
          <span>{t("against")}</span>
          <span>{t("drawdown")}</span>
          <span className="hidden lg:block">{t("free")}</span>
          <span className="hidden lg:block">{t("ten")}</span>
          <span className="hidden lg:block">{t("twenty")}</span>
          <span className="lg:hidden">{t("monthsAhead")}</span>
          <span />
        </div>
        {ranked.map((line, i) => {
          const entry = selected.find((e) => e.id === line.id);
          return (
            entry && (
              <RunDetails
                key={line.id}
                rank={i + 1}
                line={line}
                title={entry.title}
                summary={entry.summary}
                reference={reference}
                dates={dates}
                cost={cost}
                day={day}
                symbols={symbols}
                onInspectCode={() => inspectEntry(entry)}
                seek={(d) => {
                  setPin(line.id);
                  seek(d);
                  document
                    .getElementById("portfolio-summary")
                    ?.scrollIntoView?.({ block: "start" });
                }}
              />
            )
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-zinc-50 px-4 py-3 text-xs leading-5 text-muted">
        <span>
          <strong className="font-medium text-zinc-900">
            {t("unavailable")}:
          </strong>{" "}
          {t("opusStatus")} · {t("costMeaning")}
        </span>
      </div>

      <details className="my-7 rounded-2xl border border-border px-5 py-4">
        <summary className="cursor-pointer text-sm font-medium">
          {t("historyMethod")}
        </summary>
        {(
          ["marketData", "caveats", "selectionNote", "designBudget"] as const
        ).map((k) => (
          <p key={k} className="mt-3 max-w-3xl text-sm leading-6 text-muted">
            {t(k)}
          </p>
        ))}
        <a
          href={annual ? "/bench/year.json" : "/bench/history.json"}
          download
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium underline"
        >
          <Download size={15} />
          {t("historyDownload")}
        </a>
      </details>

      <StrategyInspector item={inspecting} onClose={() => setInspecting(null)} />
    </>
  );
}
