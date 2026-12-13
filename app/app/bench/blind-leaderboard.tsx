import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { BlindAttempts } from "./blind-attempts";
import {
  fmtDrawdown,
  fmtPct,
  fmtSigned,
  rankLabel,
  scoreRange,
  tone,
  type BlindData,
  type BlindRow,
  type Dimension,
  type ValidBlindAttempt,
} from "./blind-model";
import { Dot, useLabel } from "./portfolio-chart";

const columns = "md:grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_24px]";

/** Ranked models for one dimension and cost, each expandable to its attempts, then the baseline. */
export function BlindLeaderboard({
  ranked,
  equal,
  cash,
  dim,
  cost,
  openModel,
  onToggle,
  onInspect,
}: {
  ranked: BlindRow[];
  equal: BlindData["equalByCost"][number];
  cash: BlindData["cashByCost"][number];
  dim: Dimension;
  cost: number;
  openModel: string;
  onToggle: (modelId: string) => void;
  onInspect: (modelId: string, attempt: ValidBlindAttempt) => void;
}) {
  const t = useTranslations("bench");
  const active = (key: Dimension) => (dim === key ? "text-zinc-950" : "");
  return (
    <div className="mt-5 overflow-hidden rounded-2xl border border-border bg-white">
      <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_24px] items-center gap-3 border-b border-border bg-zinc-50/70 px-5 py-3 text-right text-xs font-medium text-muted md:grid">
        <span className="text-left">{t("model")}</span>
        <span className={active("overall")}>{t("compositeScore")}</span>
        <span className={active("profit")}>{t("medianReturn")}</span>
        <span className={active("risk")}>{t("medianDrawdown")}</span>
        <span className={active("consistency")}>{t("beatScoreRate")}</span>
        <span className={active("reliability")}>{t("validStrategies")}</span>
        <span />
      </div>

      {ranked.map((row, idx) => (
        <ModelRow
          key={row.id}
          row={row}
          rank={idx + 1}
          dim={dim}
          cost={cost}
          open={openModel === row.id}
          onToggle={() => onToggle(row.id)}
          onInspect={(attempt) => onInspect(row.id, attempt)}
        />
      ))}

      <BaselineRow id="equal" name={t("equal_weight")} values={equal} first />
      <BaselineRow id="cash" name={t("cash")} values={cash} />
    </div>
  );
}

/** A no-AI reference account: equal weight, or cash, which scores 0 by definition. */
function BaselineRow({
  id,
  name,
  values,
  first = false,
}: {
  id: string;
  name: string;
  values: { score: number; net: number; drawdown: number };
  first?: boolean;
}) {
  const t = useTranslations("bench");
  return (
    <div
      className={`grid grid-cols-[1fr_auto_20px] items-center gap-3 bg-zinc-50/50 px-4 py-4 text-sm tabular-nums ${columns} md:px-5 ${first ? "border-t-2 border-dashed border-zinc-200" : "border-t border-border"}`}
    >
      <span className="flex items-center gap-2.5">
        <span className="w-6 text-center text-xs text-muted">—</span>
        <Dot id={id} />
        <span className="font-medium text-zinc-800">{name}</span>
        <span className="text-xs text-muted">({t("baselineTag")})</span>
      </span>
      <span className={`text-right font-semibold ${tone(values.score)}`}>{fmtSigned(values.score, "")}</span>
      <span className={`hidden text-right md:block ${tone(values.net)}`}>{fmtSigned(values.net)}</span>
      <span className="hidden text-right text-zinc-700 md:block">{fmtDrawdown(values.drawdown)}</span>
      <span className="hidden text-right text-muted md:block">—</span>
      <span className="hidden text-right text-muted md:block">—</span>
      <span />
    </div>
  );
}

function ModelRow({
  row,
  rank,
  dim,
  cost,
  open,
  onToggle,
  onInspect,
}: {
  row: BlindRow;
  rank: number;
  dim: Dimension;
  cost: number;
  open: boolean;
  onToggle: () => void;
  onInspect: (attempt: ValidBlindAttempt) => void;
}) {
  const t = useTranslations("bench");
  const label = useLabel();
  const m = row.byCost[cost];
  const range = dim === "overall" ? scoreRange(m.scoreInterval) : null;
  return (
    <div className="border-b border-border last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={`grid w-full cursor-pointer grid-cols-[1fr_auto_20px] items-center gap-3 px-4 py-4 text-left text-sm tabular-nums transition hover:bg-zinc-50/80 ${columns} md:px-5`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-zinc-100 px-1.5 text-xs font-semibold text-zinc-700">
            {rankLabel(m.rankBand, dim, rank)}
          </span>
          <Dot id={row.id} />
          <span className="truncate font-medium text-zinc-950">{label(row.id)}</span>
        </span>

        <span className={`text-right font-semibold ${tone(m.score)} ${dim === "overall" ? "text-base" : ""}`}>
          {fmtSigned(m.score, "")}
          {range && <span className="block text-xs font-normal text-muted">{t("scoreRange", range)}</span>}
        </span>
        <span className={`hidden text-right md:block ${tone(m.medianNet)} ${dim === "profit" ? "font-semibold" : ""}`}>
          {fmtSigned(m.medianNet)}
        </span>
        <span className={`hidden text-right text-zinc-800 md:block ${dim === "risk" ? "font-semibold" : ""}`}>
          {fmtDrawdown(m.medianDrawdown)}
        </span>
        <span className={`hidden text-right text-zinc-800 md:block ${dim === "consistency" ? "font-semibold text-zinc-950" : ""}`}>
          {fmtPct(m.beatScoreRate)}
        </span>
        <span className={`hidden text-right text-zinc-800 md:block ${dim === "reliability" ? "font-semibold text-zinc-950" : ""}`}>
          {m.validCount}/{m.totalCount}
        </span>

        <ChevronDown
          size={16}
          className={`justify-self-end text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />

        <span className="col-span-full flex flex-wrap gap-x-4 gap-y-1 pl-8 text-xs text-muted md:hidden">
          <span>
            {t("medianReturn")}: <strong className={tone(m.medianNet)}>{fmtSigned(m.medianNet)}</strong>
          </span>
          <span>
            {t("drawdownShort")}: <strong>{fmtDrawdown(m.medianDrawdown)}</strong>
          </span>
          <span>
            {t("beatScoreRate")}: <strong>{fmtPct(m.beatScoreRate)}</strong>
          </span>
          <span>
            {t("validStrategies")}:{" "}
            <strong>
              {m.validCount}/{m.totalCount}
            </strong>
          </span>
        </span>
      </button>

      {open && <BlindAttempts row={row} metrics={m} cost={cost} onInspect={onInspect} />}
    </div>
  );
}
