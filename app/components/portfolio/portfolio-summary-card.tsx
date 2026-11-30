"use client";

import {
  ArrowUpRight as ArrowUpRightIcon,
  Banknote as BanknoteIcon,
  ChartPie as ChartPieIcon,
  Eye as EyeIcon,
  EyeOff as EyeOffIcon,
  Layers as LayersIcon,
  Plus as PlusIcon,
  Wallet as WalletIcon,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { InterfaceIcon } from "@/components/ui/interface-icon";
import { Button, cn, formatCurrency } from "@/components/ui";
import { useRollingNumber } from "@/hooks/use-rolling-number";
import { useI18n } from "@/i18n/i18n";
import type { PortfolioSummary } from "@/types";

/** Holdings take the brand lavender, then colors from the valley paintings. Green and red stay reserved for price moves. */
const allocationColors = [
  { fill: "bg-brand", stroke: "text-brand" },
  { fill: "bg-valley-sun", stroke: "text-valley-sun" },
  { fill: "bg-valley-bloom", stroke: "text-valley-bloom" },
  { fill: "bg-valley-lavender", stroke: "text-valley-lavender" },
  { fill: "bg-valley-meadow", stroke: "text-valley-meadow" },
];
const masked = "••••••";

/** Every dashboard card shares one surface: white, a hairline border and 24px corners. */
export const dashboardCard = "rounded-[24px] border border-border bg-panel";

/** Cards rise into place once, in reading order. Pick by the card's position on the page. */
export const rise = [
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_60ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_120ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_180ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_240ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_300ms_both]",
  "motion-safe:animate-[dashboard-rise_560ms_cubic-bezier(.22,1,.36,1)_360ms_both]",
] as const;

const roundButton = "grid size-10 shrink-0 place-items-center rounded-full border border-border text-foreground transition-[background-color,transform] duration-150 hover:bg-panel-subtle active:scale-95 focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:size-11";

function IconChip({ icon }: { icon: LucideIcon }) {
  return (
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-panel-subtle text-foreground">
      <InterfaceIcon icon={icon} size={18} strokeWidth={1.5} />
    </span>
  );
}

/** A round ↗ shortcut to the card that explains a tile. */
function ArrowLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      aria-label={label}
      className={cn(roundButton, "group")}
      href={href}
      onClick={(event) => {
        const target = document.querySelector(href);
        if (!target) return;
        event.preventDefault();
        const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
      }}
      title={label}
    >
      <ArrowUpRightIcon aria-hidden="true" className="transition-transform duration-200 ease-out group-hover:translate-x-px group-hover:-translate-y-px" size={17} strokeWidth={1.5} />
    </a>
  );
}

/** A money amount that rolls to new values. */
function Amount({ value, hidden }: { value: number; hidden: boolean }) {
  const { locale } = useI18n();
  const shown = useRollingNumber(value);
  return <>{hidden ? masked : formatCurrency(shown, locale)}</>;
}

function StatTile({ icon, label, children, action, className }: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={label} className={cn(dashboardCard, "flex min-h-44 flex-col p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <IconChip icon={icon} />
        {action}
      </div>
      <p className="mt-auto break-words pt-6 text-[1.75rem] leading-none font-medium tracking-[-0.035em] font-money tabular-nums">{children}</p>
      <h2 className="mt-2 font-normal! text-sm text-muted">{label}</h2>
    </section>
  );
}

/**
 * The portfolio's first row: total value, then what is invested, cash and how many stocks.
 * Only the total value tile carries color, and that color comes from the valley painting.
 */
export function PortfolioStatTiles({ portfolio, hidden, onToggleHidden, onDeposit }: {
  portfolio: PortfolioSummary;
  hidden: boolean;
  onToggleHidden: () => void;
  onDeposit: () => void;
}) {
  const { locale, t } = useI18n();
  const change = portfolio.changeUsd;
  const changeValue = change === undefined ? "—" : (change > 0 ? "+" : "") + formatCurrency(change, locale);
  const changeColor = !hidden && change ? change > 0 ? "text-positive" : "text-negative" : "text-muted";
  const holdings = portfolio.positions.filter(({ valueUsd }) => valueUsd > 0);
  const invested = holdings.reduce((sum, position) => sum + position.valueUsd, 0);

  return (
    <div className="grid gap-3 @lg:grid-cols-2 @5xl:grid-cols-[1.35fr_1fr_1fr_1fr] @lg:gap-4">
      <section aria-label={t("portfolio.totalValue")} className={cn("group/hero relative isolate flex min-h-44 flex-col overflow-hidden rounded-[24px] bg-panel p-5 shadow-ring", rise[0])}>
        <div aria-hidden="true" className="absolute inset-0 -z-10">
          <Image alt="" className="object-cover object-[center_35%] transition-transform duration-[1200ms] ease-out motion-safe:group-hover/hero:scale-[1.04]" fill priority sizes="(max-width: 1024px) 100vw, 420px" src="/oren-editorial-landscape-hero.webp" />
          <span className="absolute inset-0 bg-linear-to-b from-panel/10 via-panel/70 to-panel" />
        </div>
        <div className="flex items-start justify-between gap-3">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-panel/85 text-foreground backdrop-blur-sm">
            <InterfaceIcon icon={WalletIcon} size={18} strokeWidth={1.5} />
          </span>
          <button
            aria-label={t(hidden ? "portfolio.showBalances" : "portfolio.hideBalances")}
            aria-pressed={hidden}
            className="grid size-10 shrink-0 place-items-center rounded-full bg-panel/85 text-muted backdrop-blur-sm transition-transform duration-150 hover:text-foreground active:scale-95 focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:size-11"
            onClick={onToggleHidden}
            title={t(hidden ? "portfolio.showBalances" : "portfolio.hideBalances")}
            type="button"
          >
            <InterfaceIcon aria-hidden="true" icon={hidden ? EyeOffIcon : EyeIcon} size={17} strokeWidth={1.5} />
          </button>
        </div>
        <p className="mt-auto break-words pt-6 text-[clamp(2rem,4cqi,2.625rem)] leading-none font-medium tracking-[-0.04em] font-money tabular-nums">
          <Amount hidden={hidden} value={portfolio.totalValueUsd} />
        </p>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
          <h2 className="font-normal! text-muted">{t("portfolio.totalValue")}</h2>
          {change !== undefined && (
            <span className="text-xs text-muted">
              <span className={cn("font-semibold font-money tabular-nums", changeColor)}>{hidden ? masked : changeValue}</span> {t("portfolio.snapshotChange")}
            </span>
          )}
        </div>
      </section>
      <StatTile action={<ArrowLink href="#portfolio-allocation" label={t("trader.allocation")} />} className={rise[1]} icon={ChartPieIcon} label={t("portfolio.invested")}>
        <Amount hidden={hidden} value={invested} />
      </StatTile>
      <StatTile
        action={(
          <Button onClick={onDeposit} size="sm" variant="primary">
            <PlusIcon aria-hidden="true" size={15} strokeWidth={1.5} />
            {t("cashFlow.addMoney")}
          </Button>
        )}
        className={rise[2]}
        icon={BanknoteIcon}
        label={t("cashFlow.cash")}
      >
        <Amount hidden={hidden} value={portfolio.cashValueUsd} />
      </StatTile>
      <StatTile action={<ArrowLink href="#portfolio-positions" label={t("portfolio.positions")} />} className={rise[3]} icon={LayersIcon} label={t("trader.holdings")}>
        {holdings.length}
      </StatTile>
    </div>
  );
}

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP = 3;

/** A ring of the portfolio's slices. Pointing at a slice or its row names it in the middle. */
export function PortfolioAllocation({ portfolio, hidden, className }: { portfolio: PortfolioSummary; hidden: boolean; className?: string }) {
  const { locale, t } = useI18n();
  const [focused, setFocused] = useState<string>();
  const positions = portfolio.positions.filter(({ valueUsd }) => valueUsd > 0);
  const visibleCount = positions.length > allocationColors.length ? allocationColors.length - 1 : allocationColors.length;
  const other = positions.slice(visibleCount).reduce((sum, position) => sum + position.valueUsd, 0);
  const invested = positions.reduce((sum, position) => sum + position.valueUsd, 0);
  const allocations = positions.slice(0, visibleCount).map((position, index) => ({
    key: position.assetId,
    label: position.ticker,
    value: position.valueUsd,
    ...allocationColors[index],
  }));
  if (other > 0) allocations.push({ key: "other", label: t("portfolio.otherAssets"), value: other, fill: "bg-border-strong", stroke: "text-border-strong" });
  if (portfolio.cashValueUsd > 0) allocations.push({ key: "cash", label: t("cashFlow.cash"), value: portfolio.cashValueUsd, fill: "bg-foreground/55", stroke: "text-foreground/55" });
  const total = allocations.reduce((sum, { value }) => sum + value, 0);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const balance = (value: number) => hidden ? masked : formatCurrency(value, locale);
  const metrics = [
    { label: t("portfolio.colAvailable"), value: portfolio.availableValueUsd },
    { label: t("portfolio.colLocked"), value: portfolio.lockedValueUsd },
  ];
  const active = allocations.find(({ key }) => key === focused);
  const gap = allocations.length > 1 ? GAP : 0;
  const segments = allocations.map((allocation, index) => {
    const start = allocations.slice(0, index).reduce((sum, { value }) => sum + value, 0);
    const length = (allocation.value / total) * CIRCUMFERENCE;
    return { ...allocation, offset: (start / total) * CIRCUMFERENCE, dash: Math.max(length - gap, 0.5) };
  });

  return (
    <section aria-label={t("portfolio.allocation")} className={cn(dashboardCard, "flex scroll-mt-28 flex-col p-5 @lg:p-6", className)} id="portfolio-allocation">
      <div className="flex items-center gap-3">
        <IconChip icon={ChartPieIcon} />
        <h2 className="text-base">{t("trader.allocation")}</h2>
      </div>
      {total > 0 && (
        <>
          <div className="relative mx-auto mt-3 size-36">
            <svg aria-hidden="true" className="size-full -rotate-90" viewBox="0 0 120 120">
              <circle className="text-panel-subtle" cx="60" cy="60" fill="none" r={RADIUS} stroke="currentColor" strokeWidth="12" />
              {segments.map(({ key, stroke, dash, offset }) => (
                <circle
                  className={cn(stroke, "transition-[opacity,stroke-width] duration-200", focused && focused !== key && "opacity-30")}
                  cx="60"
                  cy="60"
                  fill="none"
                  key={key}
                  onPointerEnter={() => setFocused(key)}
                  onPointerLeave={() => setFocused(undefined)}
                  r={RADIUS}
                  stroke="currentColor"
                  strokeDasharray={`${dash} ${CIRCUMFERENCE - dash}`}
                  strokeDashoffset={-offset}
                  strokeWidth={focused === key ? 15 : 12}
                />
              ))}
            </svg>
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-content-center justify-items-center text-center">
              <span className="text-xl font-medium tracking-[-0.03em] font-money tabular-nums">
                {percent.format((active ? active.value : invested) / total)}
              </span>
              <span className="mt-0.5 max-w-24 truncate text-xs text-muted">{active ? active.label : t("portfolio.invested")}</span>
            </div>
          </div>
          <ul className="mt-3 mb-1">
            {allocations.map(({ key, label, value, fill }) => (
              <li
                className={cn("-mx-2 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 rounded-lg px-2 py-1.5 text-sm transition-colors", focused === key && "bg-panel-subtle")}
                key={key}
                onPointerEnter={() => setFocused(key)}
                onPointerLeave={() => setFocused(undefined)}
              >
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", fill)} />
                  {label}
                </span>
                <span className="text-muted font-money tabular-nums">{percent.format(value / total)}</span>
                <span className="text-end font-medium font-money tabular-nums">{balance(value)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <dl className="mt-auto grid grid-cols-2 gap-4 border-t border-border pt-3">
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
