"use client";

import { Plus as PlusIcon, Eye as EyeIcon, EyeOff as EyeOffIcon } from "lucide-react";
import { InterfaceIcon } from "@/components/ui/interface-icon";

import { Button, cn, formatCurrency } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import type { ReactNode } from "react";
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
    <section aria-labelledby="portfolio-allocation-title" className="flex flex-col rounded-[20px] border border-border bg-panel p-5 @lg:p-6">
      <h2 className="mb-4 text-sm font-medium text-muted" id="portfolio-allocation-title">{t("trader.allocation")}</h2>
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
      <dl className="mt-auto grid grid-cols-3 gap-3 border-t border-border pt-4">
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

/**
 * The balances strip: total value leads, then cash and the private balance as
 * equal columns. Side by side on wide screens, stacked with dividers on phones.
 */
export function PortfolioSummaryCard({ portfolio, hidden, onToggleHidden, onDeposit, privateBalance }: {
  portfolio: PortfolioSummary;
  hidden: boolean;
  onToggleHidden: () => void;
  onDeposit: () => void;
  /** Renders nothing when the private balance is off for this account. */
  privateBalance?: ReactNode;
}) {
  const { locale, t } = useI18n();
  const change = portfolio.changeUsd;
  const changeValue = change === undefined ? "—" : (change > 0 ? "+" : "") + formatCurrency(change, locale);
  const changeColor = !hidden && change ? change > 0 ? "text-positive" : "text-negative" : "text-muted";

  return (
    <section
      aria-label={t("portfolio.totalValue")}
      className="flex flex-wrap rounded-[20px] border border-accent-lavender/45 bg-linear-to-br from-panel via-panel to-accent-lavender/25 @3xl:flex-nowrap"
    >
      <div className="min-w-0 basis-full border-b border-border/70 p-5 @3xl:basis-0 @3xl:flex-[1.35] @3xl:border-e @3xl:border-b-0 @lg:p-6">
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
        <p className="mt-1 break-words text-[clamp(2rem,4cqi,2.5rem)] leading-[1.1] font-normal tracking-[-0.035em] font-money tabular-nums">{hidden ? masked : formatCurrency(portfolio.totalValueUsd, locale)}</p>
        {change !== undefined && (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
            <span className={cn("font-semibold font-money tabular-nums", changeColor)}>{hidden ? masked : changeValue}</span>
            <span>{t("portfolio.snapshotChange")}</span>
          </p>
        )}
      </div>
      <BalanceColumn
        action={
          <Button className="rounded-xl" onClick={onDeposit} size="sm" variant="primary">
            <PlusIcon aria-hidden="true" size={15} strokeWidth={1.8} />
            {t("cashFlow.addMoney")}
          </Button>
        }
        label={t("cashFlow.cash")}
        note={t("cashFlow.cashNote")}
        value={hidden ? masked : formatCurrency(portfolio.cashValueUsd, locale)}
      />
      {privateBalance}
    </section>
  );
}

/** One balance in the strip: a label, the amount, a short note and its actions. */
export function BalanceColumn({ label, icon, value, note, action, children }: {
  label: string;
  icon?: ReactNode;
  value: string;
  note?: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 basis-1/2 flex-col gap-3 border-border/70 p-5 not-last:border-e grow @3xl:basis-0 @lg:p-6">
      <div className="min-w-0">
        <h3 className="flex items-center gap-1.5 text-sm text-muted">{icon}{label}</h3>
        <p className="mt-1 text-2xl font-medium font-money tabular-nums">{value}</p>
        {note ? <p className="mt-1 hidden text-xs leading-5 text-muted @2xl:block">{note}</p> : null}
      </div>
      {children}
      {action ? <div className="mt-auto flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}
