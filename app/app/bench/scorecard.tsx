import { CheckCircle2, ChevronDown, Code2, XCircle } from "lucide-react";
import { outcomes } from "./outcomes";
import {
  Dot,
  useLabel,
  percent,
  money,
  dateLabel,
  type Line,
} from "./portfolio-chart";
import { useTranslations } from "next-intl";
import type { CheckTuple } from "./strategy-inspector";

type Details = {
  line: Line;
  reference: Line;
  dates: string[];
  cost: number;
  day: number;
};

/** Internal symbol for the uninvested share; shown as the translated "cash". */
const CASH = "Cash";

const signed = (v: number) => (v > 0 ? "+" : "") + money(v);

const tone = (v: number) =>
  v > 0 ? "text-emerald-700" : v < 0 ? "text-rose-700" : "text-zinc-900";

const assetColors: Record<string, string> = {
  QQQ: "#6941db",
  SPY: "#2563eb",
  GLD: "#d97706",
  NVDA: "#16a34a",
  AAPL: "#52525b",
  TSLA: "#dc2626",
  AMZN: "#ea580c",
  MSFT: "#0284c7",
  Cash: "#d4d4d8",
};

export function checksForDay(
  snapshots: { d: number; c: CheckTuple[] }[] | undefined,
  day: number,
) {
  if (!snapshots?.length) return [];
  let chosen: CheckTuple[] = [];
  for (const snap of snapshots) {
    if (snap.d <= day) chosen = snap.c;
    else break;
  }
  return chosen;
}

export function Headline(props: Details) {
  const t = useTranslations("bench");
  const label = useLabel();
  const result = outcomes(
    props.line,
    props.reference,
    props.dates,
    props.cost,
    props.day,
  );
  const pct = result.balance / 10000 - 1;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="rounded-2xl border border-border bg-white p-4">
        <div className="flex items-center gap-2 text-xs text-muted">
          <Dot id={props.line.id} />
          <span className="truncate">{label(props.line.id)}</span>
        </div>
        <div
          className={`mt-1.5 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${tone(result.profit)}`}
        >
          {percent(pct)}
        </div>
        <div className="mt-0.5 text-xs text-muted tabular-nums">
          {signed(result.profit)} ({money(result.balance)})
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-white p-4">
        <div className="text-xs text-muted">{t("against")}</div>
        <div
          className={`mt-1.5 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${tone(result.relative)}`}
        >
          {signed(result.relative)}
        </div>
        <div className="mt-0.5 text-xs text-muted tabular-nums">
          {t("equal_weight")}: {money(props.reference.runs[props.cost][props.day][0])}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-white p-4">
        <div className="text-xs text-muted">{t("drawdown")}</div>
        <div className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums text-zinc-950 sm:text-2xl">
          {percent(result.drawdown)}
        </div>
        <div className="mt-0.5 text-xs text-muted tabular-nums">
          {t("fillsAndFees", {
            fills: String(result.fills),
            fees: money(result.fees),
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-white p-4">
        <div className="text-xs text-muted">{t("positiveMonths")}</div>
        <div className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums text-zinc-950 sm:text-2xl">
          {result.profitable} / {result.months.length}
        </div>
        <div className="mt-0.5 text-xs text-muted tabular-nums">
          {t("monthsAheadOfEqual", { count: result.beaten })}
        </div>
      </div>
    </div>
  );
}

export function SessionSnapshot({
  line,
  title,
  day,
  date,
  cost,
  symbols,
  checks,
  onInspectCode,
}: {
  line: Line;
  title?: string;
  day: number;
  date: string;
  cost: number;
  symbols: string[];
  checks: CheckTuple[];
  onInspectCode?: () => void;
}) {
  const t = useTranslations("bench");
  const label = useLabel();
  const holding = (s: string) => (s === CASH ? t("cash") : s);
  const weights = line.runs[cost][day].slice(4);
  const cashW = Math.max(0, 10000 - weights.reduce((a, b) => a + b, 0));
  const positions = [...symbols, CASH]
    .map((s, j) => ({ s, w: weights[j] ?? cashW }))
    .filter((p) => p.w >= 5)
    .sort((a, b) => b.w - a.w);

  return (
    <div className="mt-5 rounded-2xl border border-border bg-zinc-50/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-zinc-950">
          <Dot id={line.id} />
          <span>{label(line.id)}</span>
          {title && <span className="text-muted">· {title}</span>}
          <span className="text-xs font-normal text-muted">({date})</span>
        </div>
        {onInspectCode && (
          <button
            type="button"
            onClick={onInspectCode}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
          >
            <Code2 size={13} />
            {t("inspectCode")}
          </button>
        )}
      </div>

      <div className="mt-3.5">
        <div className="mb-1.5 flex items-center justify-between text-xs text-muted">
          <span>{t("held")}</span>
          <span className="tabular-nums">
            {positions
              .map(({ s, w }) => `${holding(s)} ${(w / 100).toFixed(1)}%`)
              .join(" · ")}
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-zinc-200">
          {positions.map(({ s, w }) => (
            <div
              key={s}
              title={`${holding(s)} ${(w / 100).toFixed(1)}%`}
              style={{
                width: `${(w / 100).toFixed(2)}%`,
                backgroundColor: assetColors[s] ?? "#71717a",
              }}
            />
          ))}
        </div>
      </div>

      {line.id !== "equal" && (
        <div className="mt-4">
          <div className="mb-2 text-xs font-medium text-muted">
            {t("ruleChecks")}
          </div>
          {checks.length ? (
            <div className="flex flex-wrap gap-2">
              {checks.map(([lbl, pass, val, threshold], idx) => (
                <span
                  key={idx}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                    pass
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                      : "border-amber-200 bg-amber-50/70 text-amber-900"
                  }`}
                >
                  {pass ? (
                    <CheckCircle2 size={12} className="shrink-0 text-emerald-600" />
                  ) : (
                    <XCircle size={12} className="shrink-0 text-amber-600" />
                  )}
                  <span>{lbl}</span>
                  {val != null && (
                    <span className="font-mono text-[11px] opacity-75">
                      {val}
                      {threshold != null ? `/${threshold}` : ""}
                    </span>
                  )}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted">{t("noChecksYet")}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function RunDetails(
  props: Details & {
    title: string;
    summary: string;
    symbols: string[];
    seek: (day: number) => void;
    onInspectCode?: () => void;
    rank: number;
  },
) {
  const t = useTranslations("bench");
  const label = useLabel();
  const holding = (s: string) => (s === CASH ? t("cash") : s);
  const { line, cost, day, dates, seek, symbols, onInspectCode } = props;
  const result = outcomes(line, props.reference, dates, cost, day);
  const weights = line.runs[cost][day].slice(4);
  const positions = [...symbols, CASH]
    .map((s, j) => ({
      s,
      w: weights[j] ?? 10000 - weights.reduce((a, b) => a + b, 0),
    }))
    .filter((p) => p.w >= 5)
    .sort((a, b) => b.w - a.w);
  const rates = line.runs.map((r) => r[day][0] / 10000 - 1);

  return (
    <details className="group border-b border-border last:border-b-0">
      <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto_16px] items-center gap-2 px-4 py-4 text-sm tabular-nums marker:hidden hover:bg-zinc-50/80 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_16px] lg:grid-cols-[2fr_1fr_1fr_.9fr_.85fr_.85fr_.85fr_16px] sm:px-5">
        <span className="flex min-w-0 items-center gap-2.5 font-medium text-zinc-950">
          <span className="w-5 text-xs text-muted">{props.rank}</span>
          <Dot id={line.id} />
          <span className="truncate">{label(line.id)}</span>
        </span>
        <span className={`text-right font-medium ${tone(result.profit)}`}>
          {signed(result.profit)}
        </span>
        <span className={`hidden text-right sm:block ${tone(result.relative)}`}>
          {signed(result.relative)}
        </span>
        <span className="hidden text-right text-zinc-800 sm:block">
          {percent(result.drawdown)}
        </span>
        <span
          className={`hidden text-right lg:block ${cost === 0 ? "font-semibold text-zinc-950" : "text-muted"}`}
        >
          {percent(rates[0])}
        </span>
        <span
          className={`hidden text-right lg:block ${cost === 1 ? "font-semibold text-zinc-950" : "text-muted"}`}
        >
          {percent(rates[1])}
        </span>
        <span
          className={`hidden text-right lg:block ${cost === 2 ? "font-semibold text-zinc-950" : "text-muted"}`}
        >
          {percent(rates[2])}
        </span>
        <span className="hidden text-right sm:block lg:hidden">
          {result.beaten}/{result.months.length}
        </span>
        <ChevronDown
          size={16}
          className="text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="border-t border-border bg-zinc-50/70 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="font-medium text-zinc-950">{props.title}</h4>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-muted">
              {props.summary}
            </p>
          </div>
          {onInspectCode && (
            <button
              type="button"
              onClick={onInspectCode}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
            >
              <Code2 size={13} />
              {t("inspectCode")}
            </button>
          )}
        </div>
        <p className="my-4 text-xs font-medium text-muted">{t("monthlyHint")}</p>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-[repeat(auto-fit,minmax(62px,1fr))]">
          {result.months.map((m) => (
            <button
              key={m.key}
              type="button"
              className={`cursor-pointer rounded-lg py-2 text-xs! tabular-nums transition hover:ring-1 hover:ring-zinc-400 ${
                m.gain > 0
                  ? "bg-emerald-100/90 text-emerald-950"
                  : m.gain < 0
                    ? "bg-rose-100/90 text-rose-950"
                    : "bg-zinc-200/70 text-zinc-800"
              }`}
              onClick={() => seek(m.end)}
              title={dateLabel(dates[m.end])}
            >
              <span className="block text-[11px] opacity-80">
                {new Intl.DateTimeFormat("en-US", {
                  month: "short",
                  year: "2-digit",
                  timeZone: "UTC",
                }).format(new Date(dates[m.end]))}
              </span>
              <span className="mt-0.5 block font-medium">{percent(m.gain)}</span>
            </button>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>
            <strong className="font-medium text-zinc-900">{t("held")}</strong> (
            {dateLabel(dates[day])}):{" "}
            {positions
              .map(({ s, w }) => `${holding(s)} ${(w / 100).toFixed(1)}%`)
              .join(" · ")}
          </span>
          <span>
            {t("figures", {
              fills: result.fills,
              cost: money(result.fees),
              loss: percent(result.drawdown),
            })}
          </span>
        </div>
      </div>
    </details>
  );
}
