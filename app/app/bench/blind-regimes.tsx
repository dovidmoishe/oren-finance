import { useBenchData } from "./bench-data";
import { useTranslations } from "next-intl";
import { fmtDrawdown, fmtSigned, tone, type BlindRow } from "./blind-model";
import { Dot, useLabel } from "./portfolio-chart";

/** Median result per model in each hidden regime, with the equal-weight row last. */
export function BlindRegimes({ ranked, cost }: { ranked: BlindRow[]; cost: number }) {
  const { blind } = useBenchData();
  const t = useTranslations("bench");
  const label = useLabel();
  return (
    <section className="mt-10">
      <h3 className="text-xl font-medium tracking-tight">{t("regimeMatrixTitle")}</h3>
      <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted">{t("regimeMatrixHint")}</p>

      <div className="mt-4 overflow-x-auto rounded-2xl border border-border bg-white">
        <table className="w-full min-w-[640px] text-left text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border bg-zinc-50/70">
              <th className="px-5 py-3.5 font-medium text-muted">{t("model")}</th>
              {blind.windows.map((w) => (
                <th key={w.index} className="px-4 py-3.5 text-right font-medium">
                  <div className="text-zinc-950">{w.regimeLabel}</div>
                  <div className="text-xs font-normal text-muted">
                    {w.from.slice(5)} → {w.to.slice(5)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ranked.map((row) => (
              <tr key={row.id} className="border-b border-border">
                <th className="px-5 py-3.5 font-medium text-zinc-950">
                  <span className="flex items-center gap-2">
                    <Dot id={row.id} />
                    {label(row.id)}
                  </span>
                </th>
                {row.byCost[cost].byWindow.map((cell, wi) => (
                  <td key={wi} className="px-4 py-3.5 text-right">
                    {cell ? (
                      <div>
                        <span className={`font-medium ${tone(cell.net)}`}>{fmtSigned(cell.net)}</span>
                        <div className="text-xs text-muted">
                          {t("regimeDrawdown", { drawdown: fmtDrawdown(cell.drawdown, 1) })} ·{" "}
                          <span className={tone(cell.excess)}>
                            {t("versusEqual", {
                              value: `${cell.excess >= 0 ? "+" : ""}${cell.excess.toFixed(1)}%`,
                            })}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t-2 border-dashed border-zinc-200 bg-zinc-50/50">
              <th className="px-5 py-3.5 font-medium text-zinc-800">
                <span className="flex items-center gap-2">
                  <Dot id="equal" />
                  {t("equal_weight")}
                </span>
              </th>
              {blind.windows.map((w) => {
                const eqW = w.equalByCost[cost];
                return (
                  <td key={w.index} className="px-4 py-3.5 text-right">
                    <span className={`font-medium ${tone(eqW.net)}`}>{fmtSigned(eqW.net)}</span>
                    <div className="text-xs text-muted">
                      {t("regimeDrawdown", { drawdown: fmtDrawdown(eqW.drawdown, 1) })}
                    </div>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
