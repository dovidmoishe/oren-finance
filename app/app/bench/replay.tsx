"use client";
import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { formatUsd } from "@/lib/strategies";
import type { Evidence } from "./evidence";
import { names } from "./study";
import { useTranslations } from "next-intl";
const labels = [
  "momentum",
  "oren_rules",
  "buy_and_hold",
  "equal_weight",
  "cash",
] as const;
const colors = ["#7350cd", "#10826c", "#396aac", "#bd6727", "#9d9da3"];
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
export function Replay({ panel }: { panel: Evidence["study"] }) {
  const last = panel.dates.length - 1;
  const authors = [
    ...new Set(panel.implementations.map((id) => id.split("/")[0])),
  ].map((id) => names[id] ?? id);
  const series = labels.flatMap((id, i) => {
    if (id === "momentum" && !panel.implementations.length) return [];
    const data = panel.curves.find((c) => c.id === id);
    if (!data) throw new Error("Missing replay");
    return [{ id, color: colors[i], runs: data.runs }];
  });

  const t = useTranslations("bench");
  const [playing, setPlaying] = useState(false);
  const [day, setDay] = useState(last);
  const [stress, setStress] = useState(0);
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    if (!playing || day === last) return;
    const timer = setTimeout(() => setDay(day + 1), 65);
    return () => clearTimeout(timer);
  }, [playing, day, last]);
  const active = playing && day < last;
  const shown = series.filter((c) => !hidden.includes(c.id));
  const values = shown.flatMap((s) => s.runs[stress].points);
  const min = Math.min(9500, Math.floor(Math.min(...values) / 500) * 500);
  const max = Math.max(10500, Math.ceil(Math.max(...values) / 500) * 500);
  const x = (i: number) => (i / last) * 900;
  const y = (value: number) => 290 - ((value - min) / (max - min)) * 275;
  const line = (points: number[]) =>
    points
      .slice(0, day + 1)
      .map((v, i) => (i ? "L" : "M") + x(i).toFixed(2) + " " + y(v).toFixed(2))
      .join(" ");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-2xl font-medium tracking-tight">{t("playback")}</h2>
        <div className="flex rounded-xl bg-panel-subtle p-1">
          {(["base", "stress"] as const).map((key, i) => (
            <button
              className="cursor-pointer rounded-lg px-3 py-2 text-sm aria-pressed:bg-white aria-pressed:shadow-sm"
              key={key}
              aria-pressed={i === stress}
              onClick={() => setStress(i)}
            >
              {t(key)}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">
        {authors.length ? (
          <>
            {t("replayIntro")}{" "}
            {t("shared", {
              count: panel.implementations.length,
              models: new Intl.ListFormat("en").format(authors),
            })}
          </>
        ) : (
          t("baselineOnly")
        )}
      </p>
      {panel.excluded.map(({ id }) => {
        const [model, attempt] = id.split("/");
        return (
          <p key={id} className="mt-3 text-sm text-amber-800">
            {t("excluded", { model: names[model] ?? model, attempt })}
          </p>
        );
      })}
      <div className="mt-7 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {series.map((s) => (
          <button
            className="cursor-pointer rounded-lg border border-border px-3 py-3 text-left aria-pressed:opacity-100 opacity-45"
            key={s.id}
            aria-pressed={!hidden.includes(s.id)}
            disabled={shown.length === 1 && shown[0].id === s.id}
            onClick={() =>
              setHidden(
                hidden.includes(s.id)
                  ? hidden.filter((k) => k !== s.id)
                  : [...hidden, s.id],
              )
            }
          >
            <span className="flex items-center gap-2 text-xs text-muted">
              <svg width="10" height="10" aria-hidden>
                <circle cx="5" cy="5" r="5" fill={s.color} />
              </svg>
              {t(s.id)}
            </span>
            <span className="mt-1 block text-lg font-medium tabular-nums">
              {money.format(s.runs[stress].points[day])}
            </span>
          </button>
        ))}
      </div>
      <div className="relative my-7 pl-14">
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            className="absolute left-0 -translate-y-1/2 text-xs text-muted"
            style={{ top: ((15 + (275 * i) / 4) / 305) * 100 + "%" }}
            key={i}
          >
            {money.format(max - ((max - min) * i) / 4)}
          </span>
        ))}
        <svg
          viewBox="0 0 900 305"
          preserveAspectRatio="none"
          className="h-60 w-full overflow-visible sm:h-80"
          role="img"
          aria-label={t("chart")}
        >
          <defs>
            <linearGradient id="shade" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#926bee" stopOpacity=".21" />
              <stop offset="1" stopColor="#926bee" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((i) => (
            <path key={i} d={`M0 ${15 + (i * 275) / 4}H900`} stroke="#e9e8eb" />
          ))}
          {shown
            .slice()
            .reverse()
            .map((s) => {
              const points = s.runs[stress].points;
              return (
                <g key={s.id}>
                  {s.id === "momentum" && (
                    <path
                      d={line(points) + " L" + x(day) + " 290 H0Z"}
                      fill="url(#shade)"
                    />
                  )}
                  <path
                    d={line(points)}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={s.id === "momentum" ? 2.5 : 1.5}
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}
          <path d={`M${x(day)} 15V290`} stroke="#888" strokeDasharray="3 4" />
        </svg>
      </div>
      <div className="flex items-center gap-4">
        <button
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-black text-white"
          aria-label={t(active ? "pause" : "play")}
          onClick={() => {
            if (day === last) setDay(0);
            setPlaying(!active);
          }}
        >
          {active ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <input
          type="range"
          min={0}
          max={last}
          value={day}
          onChange={(e) => {
            setPlaying(false);
            setDay(+e.target.value);
          }}
          className="min-w-0 flex-1 cursor-pointer accent-[#7350cd]"
          aria-label={t("market")}
        />
        <button
          className="cursor-pointer p-2"
          aria-label={t("restart")}
          onClick={() => {
            setDay(0);
            setPlaying(false);
          }}
        >
          <RotateCcw size={17} />
        </button>
      </div>
      <p className="mt-3 text-center font-mono text-xs text-muted">
        {panel.dates[day]} · {t("day", { n: day + 1, total: last + 1 })}
      </p>
      <section className="mt-12">
        <h3 className="text-xl font-medium">{t("summary")}</h3>
        <p className="my-2 text-sm text-muted">
          {t("ledger", { n: last + 1 })}
        </p>
        <div className="overflow-x-auto">
          <table className="mt-5 w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead>
              <tr>
                {(
                  ["rule", "change", "drawdown", "orders", "charge"] as const
                ).map((k) => (
                  <th
                    className="px-3 pb-3 text-xs font-normal text-muted first:pl-0 first:text-left"
                    key={k}
                  >
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map((s) => {
                const r = s.runs[stress].summary;
                const pct = new Intl.NumberFormat("en-US", {
                  style: "percent",
                  minimumFractionDigits: 2,
                });
                return (
                  <tr key={s.id} className="border-t border-border">
                    <th className="py-4 text-left font-medium">{t(s.id)}</th>
                    <td className="px-3">{pct.format(r.returnPct / 100)}</td>
                    <td className="px-3">
                      {pct.format(r.maxDrawdownPct / 100)}
                    </td>
                    <td className="px-3">{r.orders}</td>
                    <td className="px-3">{formatUsd(r.costUsd, "en-US")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
