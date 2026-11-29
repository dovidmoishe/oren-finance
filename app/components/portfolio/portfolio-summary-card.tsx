"use client";

import { Plus as PlusIcon, Eye as EyeIcon, EyeOff as EyeOffIcon } from "lucide-react";
import { InterfaceIcon } from "@/components/ui/interface-icon";

import { Button, cn, formatCurrency } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import type { PortfolioSummary } from "@/types";

/** Holdings take the brand lavender, then colors from the valley paintings. Green and red stay reserved for price moves. */
const allocationColors = ["bg-brand", "bg-valley-sun", "bg-valley-bloom", "bg-valley-lavender", "bg-valley-meadow"];
const masked = "••••••";

export function PortfolioAllocation({ portfolio, hidden }: { portfolio: PortfolioSummary; hidden: boolean }) {
  const { locale, t } = useI18n();
  const positions = portfolio.positions.filter(({ valueUsd }) => valueUsd > 0);
  const visibleCount = positions.length > allocationColors.length ? allocationColors.length - 1 : allocationColors.length;
  const other = positions.slice(visibleCount).reduce((sum, position) => sum + position.valueUsd, 0);
  const allocations = positions.slice(0, visibleCount).map((position, index) => ({
    key: position.assetId,
    label: position.ticker,
    value: position.valueUsd,
    color: allocationColors[index],
  }));
  if (other > 0) allocations.push({ key: "other", label: t("portfolio.otherAssets"), value: other, color: "bg-border-strong" });
  if (portfolio.cashValueUsd > 0) allocations.push({ key: "cash", label: t("cashFlow.cash"), value: portfolio.cashValueUsd, color: "bg-foreground/55" });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const balance = (value: number) => hidden ? masked : formatCurrency(value, locale);
  const metrics = [
    { label: t("portfolio.colAvailable"), value: portfolio.availableValueUsd },
    { label: t("portfolio.colLocked"), value: portfolio.lockedValueUsd },
    { label: t("portfolio.cashLabel"), value: portfolio.cashValueUsd },
  ];

  return (
    <section aria-label={t("portfolio.allocation")} className="rounded-2xl border border-border px-4 py-5 @lg:px-6">
      {allocations.length > 0 && (
        <>
          <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-panel-subtle">
            {allocations.map(({ key, value, color }) => (
              <span className={cn("min-w-0 basis-0 rounded-full", color)} key={key} style={{ flexGrow: value }} />
            ))}
          </div>
          <ul className="my-4 divide-y divide-border">
            {allocations.map(({ key, label, value, color }) => (
              <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 py-3 text-sm" key={key}>
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", color)} />
                  {label}
                </span>
                <span className="text-muted font-money tabular-nums">{percent.format(value / portfolio.totalValueUsd)}</span>
                <span className="text-end font-medium font-money tabular-nums">{balance(value)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <dl className="grid grid-cols-2 gap-4 @sm:grid-cols-3">
        {metrics.map(({ label, value }) => (
          <div className="min-w-0" key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-1 break-words text-sm font-semibold font-money tabular-nums">{balance(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function PortfolioSummaryCard({ portfolio, hidden, onToggleHidden, onDeposit }: {
  portfolio: PortfolioSummary;
  hidden: boolean;
  onToggleHidden: () => void;
  onDeposit: () => void;
}) {
  const { locale, t } = useI18n();
  const change = portfolio.changeUsd;
  const changeValue = change === undefined ? "—" : (change > 0 ? "+" : "") + formatCurrency(change, locale);
  const changeColor = !hidden && change ? change > 0 ? "text-positive" : "text-negative" : "text-muted";

  return (
    <section aria-label={t("portfolio.totalValue")} className="rounded-[20px] border border-accent-lavender/45 bg-linear-to-br from-panel via-panel to-accent-lavender/30 p-5 shadow-[0_4px_20px_rgb(18_15_11/.025)] @lg:px-8 @lg:py-8">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h2 className="text-sm font-medium text-muted">{t("portfolio.totalValue")}</h2>
            <button
              aria-label={t(hidden ? "portfolio.showBalances" : "portfolio.hideBalances")}
              aria-pressed={hidden}
              className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-panel hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:size-10"
              onClick={onToggleHidden}
              title={t(hidden ? "portfolio.showBalances" : "portfolio.hideBalances")}
              type="button"
            >
              <InterfaceIcon aria-hidden="true" icon={hidden ? EyeOffIcon : EyeIcon} size={16} strokeWidth={1.7} />
            </button>
          </div>
          <p className="break-words mt-2 text-[clamp(2rem,4.5cqi,3rem)] leading-[1.1] font-normal tracking-[-0.035em] font-money tabular-nums">{hidden ? masked : formatCurrency(portfolio.totalValueUsd, locale)}</p>
          {change !== undefined && (
            <p className="mt-4 flex flex-wrap items-baseline gap-x-2 text-xs text-muted @lg:text-sm">
              <span className={cn("font-semibold font-money tabular-nums", changeColor)}>{hidden ? masked : changeValue}</span>
              <span>{t("portfolio.snapshotChange")}</span>
            </p>
          )}
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border/60 pt-5">
        <div className="min-w-0">
          <h3 className="text-sm text-muted">{t("cashFlow.cash")}</h3>
          <p className="mt-1 text-2xl font-medium font-money tabular-nums">{hidden ? masked : formatCurrency(portfolio.cashValueUsd, locale)}</p>
          <p className="mt-1 text-xs leading-5 text-muted">{t("cashFlow.cashNote")}</p>
        </div>
        <Button className="rounded-xl" onClick={onDeposit} size="md" variant="primary">
          <PlusIcon aria-hidden="true" size={16} strokeWidth={1.8} />
          {t("cashFlow.addMoney")}
        </Button>
      </div>
    </section>
  );
}
