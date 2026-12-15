"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOrenAuth } from "@/components/auth/auth-context";
import { formatNumber, formatPercent, formatRelativeTime } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { getHolders, type HolderCardData } from "@/services/holder-service";

export function StockHolders({ assetId }: { assetId: string }) {
  const { userId, authenticated, getAccessToken } = useOrenAuth();
  const { t } = useI18n();
  const { data } = useQuery({
    queryKey: ["account", userId, "holders", assetId],
    enabled: Boolean(authenticated && userId),
    queryFn: ({ signal }) => getHolders(assetId, getAccessToken, signal),
    staleTime: 3600000,
  });
  if (!authenticated || !userId || !data) return null;
  return data.available ? (
    <HolderView key={assetId} data={data} />
  ) : (
    <p className="mt-4 text-sm text-muted">{t("stock.noHolders")}</p>
  );
}

export function HolderView({ data }: { data: HolderCardData }) {
  const { locale, t } = useI18n();
  const [all, setAll] = useState(false);
  const d = data.distribution;
  const bands = d ? [d.top10Pct, d.rank11to20Pct, d.rank21to40Pct, d.restPct] : [];
  const labels = [t("stock.topTen"), "11–20", "21–40", t("stock.rest")];
  const colors = ["bg-foreground", "bg-foreground/65", "bg-foreground/40", "bg-foreground/15"];
  const end = Date.parse(data.history.at(-1)?.day ?? "");
  const rows = data.history.filter((row) => all || end - Date.parse(row.day) <= 30 * 86400000);
  const min = Math.min(...rows.map((r) => r.count)),
    max = Math.max(...rows.map((r) => r.count));
  const start = Date.parse(rows[0]?.day ?? "");
  const line = rows
    .map((r) =>
      [
        (1000 * (Date.parse(r.day) - start)) / Math.max(1, end - start),
        105 - (100 * (r.count - min)) / Math.max(1, max - min),
      ].join(","),
    )
    .join(" ");
  const kinds = {
    issuer: t("stock.issuerWallet"),
    exchange: t("stock.exchangeWallet"),
    pool: t("stock.poolWallet"),
    unknown: "",
    investor: "",
  };
  return (
    <section className="mt-4 space-y-4 rounded-2xl border border-border p-5">
      <h3 className="font-medium">{t("stock.whoHolds", { symbol: data.symbol })}</h3>
      <div className="flex flex-wrap items-baseline gap-4 tabular-nums">
        <strong className="text-2xl">{formatNumber(data.holderCount, locale)}</strong>
        <span>
          {t("stock.holderWeek")} {formatPercent(data.holderGrowth7dPct, locale)}
        </span>
        <span>
          {t("stock.holderMonth")} {formatPercent(data.holderGrowth30dPct, locale)}
        </span>
      </div>
      <div className="flex gap-3 text-sm">
        {[false, true].map((v) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={all === v}
            onClick={() => setAll(v)}
            className="text-muted aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {v ? t("stock.maxHistory") : t("stock.holderMonth")}
          </button>
        ))}
      </div>
      {rows.length > 1 && (
        <figure>
          <svg
            viewBox="0 0 1000 110"
            preserveAspectRatio="none"
            className="h-28 w-full"
            role="img"
            aria-label={t("stock.holderRange", { low: formatNumber(min, locale), high: formatNumber(max, locale) })}
          >
            <polyline points={line} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="2" />
          </svg>
          <figcaption className="flex justify-between text-xs text-muted">
            <span>{rows[0].day}</span>
            <span>{rows.at(-1)?.day}</span>
          </figcaption>
        </figure>
      )}
      {d && (
        <div>
          <div className="flex h-2 overflow-hidden rounded-full">
            {bands.map((pct, i) => (
              <span key={labels[i]} className={colors[i]} style={{ width: pct + "%" }} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-xs">
            {bands.map((pct, i) => (
              <span key={labels[i]}>
                <span className={`mr-1 inline-block size-2 rounded-full ${colors[i]}`} />
                {labels[i]} {formatPercent(pct, locale, false)}
              </span>
            ))}
          </div>
        </div>
      )}
      {data.flow !== null && <p>{t("stock.matchedFlow", { flow: formatPercent(data.flow, locale) })}</p>}
      {data.holders.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">{t("stock.rankedHolders")}</summary>
          <ol className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
            {data.holders.map((h, i) => (
              <li key={h.explorer}>
                {i + 1}
                {". "}
                <a href={h.explorer} target="_blank" rel="noreferrer" className="underline">
                  {kinds[h.kind] || h.short}
                </a>
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className="text-xs text-muted">
        <a className="underline" href="https://www.coingecko.com/en/api" rel="noreferrer" target="_blank">
          {t("stock.holderSource")}
        </a>{" "}
        · {formatRelativeTime(data.sourceUpdatedAt ?? undefined, locale, { unknown: "—" })} ·{" "}
        {data.dataQuality === "stale"
          ? t("stock.staleHolders")
          : data.dataQuality === "partial"
            ? t("stock.partialHolders")
            : null}{" "}
        {t("stock.holderNote")}
      </p>
    </section>
  );
}
