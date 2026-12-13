import { useTranslations } from "next-intl";
import { names } from "./study";
import { formatUsd } from "@/lib/strategies";
export type Line = { id: string; runs: number[][][] };
const colors: Record<string, string> = {
  "gpt-5.5": "#6941db",
  "claude-opus-5-5": "#a21caf",
  "claude-fable-5-1": "#cd6507",
  "gpt-6-astra": "#40318e",
  "gpt-6.1-sol": "#2563eb",
  "claude-sonnet-5-5": "#cd3279",
  "claude-haiku-5-5": "#0589a8",
  "gpt-6-luna": "#937109",
  "grok-4.7": "#e33d32",
  "gemini-4-neon": "#14953a",
  equal: "#252633",
  cash: "#a1a1aa",
};
/** Display name for a model id, or the translated equal-weight baseline. */
export function useLabel() {
  const t = useTranslations("bench");
  return (id: string) => (id === "equal" ? t("equal_weight") : (names[id] ?? id));
}
export const money = (v: number) => formatUsd(v, "en-US");
export const percent = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "percent",
    signDisplay: "exceptZero",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(v);
export const dateLabel = (d: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(d));
export function Dot({ id }: { id: string }) {
  return (
    <span
      aria-hidden
      className={
        id === "equal"
          ? "w-3 shrink-0 border-t-2 border-dashed"
          : "size-2.5 shrink-0 rounded-full"
      }
      style={{ backgroundColor: id === "equal" ? undefined : colors[id] }}
    />
  );
}
export function PortfolioChart({
  lines,
  dates,
  day,
  cost,
  focus,
  seek,
}: {
  lines: Line[];
  dates: string[];
  day: number;
  cost: number;
  focus: string;
  seek: (i: number) => void;
}) {
  const t = useTranslations("bench");
  const label = useLabel();
  const last = dates.length - 1;
  const values = lines.flatMap((l) => l.runs[cost].map((p) => p[0]));
  const min = Math.floor(Math.min(...values) / 500) * 500;
  const max = Math.ceil(Math.max(...values) / 500) * 500;
  const x = (i: number) => (i * 960) / last;
  const y = (v: number) => 12 + (260 * (max - v)) / (max - min);
  const sorted = lines
    .slice()
    .sort((a, b) => Number(a.id === focus) - Number(b.id === focus));
  return (
    <div className="relative mb-8 mt-4 h-60 sm:h-[304px]">
      <div
        className="absolute inset-y-0 left-0 right-14 touch-pan-y cursor-crosshair"
        onPointerDown={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          seek(
            Math.max(
              0,
              Math.min(
                last,
                Math.round((last * (e.clientX - box.left)) / box.width),
              ),
            ),
          );
        }}
      >
        <svg
          role="img"
          aria-label={t("chart")}
          className="size-full overflow-visible"
          viewBox="0 0 960 284"
          preserveAspectRatio="none"
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              d={`M0 ${12 + i * 65}H960`}
              stroke="#ebeaf0"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path
            d={`M0 ${y(10000)}H960`}
            stroke="#aba9b2"
            strokeDasharray="3 4"
          />
          {sorted.map(({ id, runs }) => (
            <path
              key={id}
              aria-label={label(id)}
              d={runs[cost]
                .slice(0, day + 1)
                .map(
                  ([v], i) =>
                    (i ? "L" : "M") + x(i).toFixed(2) + " " + y(v).toFixed(2),
                )
                .join(" ")}
              stroke={colors[id]}
              fill="none"
              strokeWidth={focus === id ? 3 : 1.8}
              opacity={focus && focus !== id && id !== "equal" ? 0.1 : 1}
              strokeDasharray={id === "equal" ? "6 4" : undefined}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {day < last && (
            <path
              d={`M${x(day)} 0V284`}
              stroke="#9794a0"
              strokeDasharray="3 3"
            />
          )}
        </svg>
        {sorted
          .filter((l) => !focus || focus === l.id)
          .map(({ id, runs }) => (
            <span
              key={id}
              aria-hidden
              className="absolute size-2 -translate-1/2 rounded-full ring-1 ring-white"
              style={{
                left: x(day) / 9.6 + "%",
                top: y(runs[cost][day][0]) / 2.84 + "%",
                backgroundColor: colors[id],
              }}
            />
          ))}
        <div className="flex justify-between pt-2 text-xs text-muted">
          {[0, 0.25, 0.5, 0.75, 1].map((k) => (
            <span key={k}>
              {new Intl.DateTimeFormat("en-US", {
                month: "short",
                year: "2-digit",
                timeZone: "UTC",
              }).format(new Date(dates[Math.round(k * last)]))}
            </span>
          ))}
        </div>
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className="absolute right-0 -translate-y-1/2 text-xs tabular-nums text-muted"
          style={{ top: (12 + i * 65) / 2.84 + "%" }}
        >
          {money(max - (i * (max - min)) / 4)}
        </span>
      ))}
    </div>
  );
}
