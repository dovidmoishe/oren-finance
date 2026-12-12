"use client";

import { formatDate } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import type { HistoryPeriod, PeriodStats, VersionHistory } from "@/lib/strategies";

const pct = (value: number, locale: string, signed = false) =>
  new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1, signDisplay: signed ? "exceptZero" : "auto" }).format(value / 100);

/**
 * How the rules behaved since 2000 next to simply holding the same assets:
 * the full period up top, then each era, then the disclaimer. No headline return.
 */
export function HistoryCompare({ periods }: { periods: HistoryPeriod[] }) {
  const { locale, t } = useI18n();
  const [full, ...eras] = periods;
  if (!full) return null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <StatsTile label={t("strategies.page.theseRules")} stats={full.strategy} highlight />
        <StatsTile label={t("strategies.page.justHolding")} stats={full.buyAndHold} />
      </div>
      {eras.length > 0 && (
        <table className="w-full table-fixed text-left text-sm tabular-nums">
          <thead className="text-xs text-muted">
            <tr>
              <th className="w-[34%] pb-1.5 font-medium" scope="col">{t("artifacts.strategyDraft.period")}</th>
              <th className="pb-1.5 font-medium" scope="col">{t("strategies.page.theseRules")}</th>
              <th className="pb-1.5 font-medium" scope="col">{t("strategies.page.justHolding")}</th>
            </tr>
          </thead>
          <tbody>
            {eras.map((period) => (
              <tr className="border-t border-border" key={period.label}>
                <th className="py-2 font-normal text-muted" scope="row">{period.label}</th>
                <td className="py-2">{period.strategy ? t("artifacts.strategyDraft.perYear", { pct: pct(period.strategy.cagrPct, locale, true) }) : "—"}</td>
                <td className="py-2">{period.buyAndHold ? t("artifacts.strategyDraft.perYear", { pct: pct(period.buyAndHold.cagrPct, locale, true) }) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-xs text-muted">{t("strategies.card.disclaimer")}</p>
    </div>
  );
}

function StatsTile({ label, stats, highlight = false }: { label: string; stats: PeriodStats | null; highlight?: boolean }) {
  const { locale, t } = useI18n();
  return (
    <div className={highlight ? "rounded-xl bg-panel-subtle p-3" : "rounded-xl border border-border p-3"}>
      <p className="text-xs text-muted">{label}</p>
      {stats ? (
        <>
          <p className="mt-1 font-display text-2xl font-medium tabular-nums">{t("artifacts.strategyDraft.perYear", { pct: pct(stats.cagrPct, locale, true) })}</p>
          <p className="mt-0.5 text-xs text-muted tabular-nums">{t("strategies.page.worstDrop", { pct: pct(stats.maxDrawdownPct, locale) })}</p>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">{t("artifacts.strategyDraft.noData")}</p>
      )}
    </div>
  );
}

/** What the rules held at the last close the checks read, largest first, as one bar. */
export function LatestHoldings({ latest }: { latest: NonNullable<VersionHistory["latest"]> }) {
  const { locale, t } = useI18n();
  const rows = Object.entries(latest.targets).sort((a, b) => b[1] - a[1]);
  const cash = Math.max(0, 1 - rows.reduce((sum, [, w]) => sum + w, 0));
  const all = cash > 0.005 ? [...rows, [t("strategies.page.cash"), cash] as const] : rows;
  const shades = ["bg-foreground", "bg-foreground/70", "bg-foreground/45", "bg-foreground/25", "bg-foreground/15"];
  return (
    <div className="space-y-3">
      <div aria-hidden className="flex h-2.5 overflow-hidden rounded-full bg-panel-subtle">
        {all.map(([name, weight], i) => (
          <span className={shades[Math.min(i, shades.length - 1)]} key={name} style={{ width: `${weight * 100}%` }} />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
        {all.map(([name, weight], i) => (
          <li className="flex items-center gap-2" key={name}>
            <span aria-hidden className={`size-2 shrink-0 rounded-full ${shades[Math.min(i, shades.length - 1)]}`} />
            <span className="font-medium">{name}</span>
            <span className="ml-auto text-muted tabular-nums">{pct(weight * 100, locale)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">{t("strategies.page.holdsAsOf", { date: formatDate(latest.at, locale) })}</p>
    </div>
  );
}
