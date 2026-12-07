"use client";

import {
  ArrowLeftRight as ArrowLeftRightIcon,
  ArrowUpDown as ArrowUpDownIcon,
  CircleAlert as CircleAlertIcon,
  LoaderCircle as LoaderCircleIcon,
  WalletCards as WalletCardsIcon,
} from "lucide-react";
import { Button, cn, formatCurrency } from "@/components/ui";
import { StockLogo } from "@/components/stock/stock-logo";
import type { TradeTicketModel } from "@/hooks/use-trade-ticket";
import { useI18n } from "@/i18n/i18n";

function TokenBadge({
  symbol,
  name,
  logoUrl,
  tone = "stock",
}: {
  symbol: string;
  name: string;
  logoUrl?: string;
  tone?: "stock" | "cash";
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <StockLogo
        className={cn(
          "size-6 rounded-full border border-border p-0.5",
          logoUrl ? "bg-asset-surface" : tone === "cash" ? "bg-accent-yellow" : "bg-accent-pink",
        )}
        logoUrl={logoUrl}
        name={name}
        size={24}
        ticker={symbol}
      />
      <div className="min-w-0">
        <p className="truncate font-display text-sm font-semibold leading-tight">{symbol}</p>
        <p className="truncate text-[11px] leading-tight text-muted">{name}</p>
      </div>
    </div>
  );
}

function RouteRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 text-xs">
      <span className="text-muted">{label}</span>
      <span className="text-right font-money text-xs font-medium tabular-nums">{value}</span>
    </div>
  );
}

/** The pay and receive panels with the flip button between them. */
export function TicketAmounts({ ticket }: { ticket: TradeTicketModel }) {
  const { t } = useI18n();
  const { input, output } = ticket.amounts;
  return (
    <div className="relative space-y-1.5">
      <div className="rounded-[16px] border border-border bg-panel-subtle p-2.5">
        <div className="flex items-center justify-between text-xs uppercase tracking-[0.12em] text-muted">
          <span>{input.label}</span>
          <div className="flex items-center gap-2 normal-case tracking-normal">
            <button
              className="rounded-full bg-panel px-2 py-0.5 text-[10px] font-semibold text-foreground shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
              disabled={input.maxDisabled}
              onClick={input.fillMax}
              type="button"
            >
              {t("ticket.max")}
            </button>
            <span>{input.balance}</span>
          </div>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <TokenBadge logoUrl={input.logoUrl} name={input.name} symbol={input.symbol} tone={input.tone} />
          <input
            aria-label={t("ticket.amountLabel", { symbol: input.symbol })}
            className="min-w-0 flex-1 bg-transparent text-right font-money! text-xl! font-semibold! tabular-nums! outline-none placeholder:text-muted-2"
            inputMode="decimal"
            onChange={(event) => ticket.changeAmount(event.target.value)}
            placeholder="0"
            value={ticket.amount}
          />
        </div>
      </div>

      <button aria-label={ticket.side === "buy" ? t("ticket.switchToSell") : t("ticket.switchToBuy")} className="absolute left-1/2 top-[calc(50%-16px)] z-10 grid h-8 w-8 -translate-x-1/2 place-items-center rounded-full border-4 border-background bg-panel shadow-sm hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-offset-2" onClick={() => ticket.changeSide(ticket.side === "buy" ? "sell" : "buy")} type="button">
        <ArrowUpDownIcon size={20} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" />
      </button>

      <div className="rounded-[16px] border border-border bg-panel-subtle p-2.5">
        <div className="flex items-center justify-between text-xs uppercase tracking-[0.12em] text-muted">
          <span>{output.label}</span>
          <span>{output.estimate}</span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <TokenBadge logoUrl={output.logoUrl} name={output.name} symbol={output.symbol} tone={output.tone} />
          <p className="min-w-0 flex-1 truncate text-right font-money text-xl font-semibold tabular-nums">
            {output.value}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Limit price input and the technical-analysis zone shortcuts. */
export function TicketLimitFields({ ticket, id }: { ticket: TradeTicketModel; id: string }) {
  const { locale, t } = useI18n();
  const { stock, limitZones } = ticket;
  return (
    <div className="mb-2 space-y-2" hidden={ticket.orderMode !== "limit"} id={id}>
        <div className="rounded-[18px] border border-border bg-panel-subtle px-3 py-2.5">
          <div className="flex items-center justify-between text-xs uppercase tracking-[0.12em] text-muted">
            <span>{t("ticket.limitPriceUsd")}</span>
            {stock.priceUsd ? <span>{t("ticket.market", { price: formatCurrency(stock.priceUsd, locale) })}</span> : null}
          </div>
          <input
            aria-label={t("ticket.limitPriceAria")}
            className="mt-1.5 w-full bg-transparent font-money! text-2xl! font-semibold! tabular-nums! outline-none placeholder:text-muted-2"
            inputMode="decimal"
            onChange={(event) => ticket.setLimitPrice(event.target.value)}
            placeholder="0.00"
            value={ticket.limitPrice}
          />
        </div>
        {limitZones?.length ? (
          <div className="flex flex-wrap gap-2">
            {limitZones
              .filter((zone) => zone.side === ticket.side)
              .map((zone) => (
                <button
                  className="rounded-full bg-panel px-3 py-1.5 text-xs font-semibold shadow-sm ring-1 ring-border"
                  key={`${zone.side}-${zone.preferredUsd}`}
                  onClick={() => ticket.setLimitPrice(String(zone.preferredUsd))}
                  type="button"
                >
                  {t("ticket.taZone", { price: formatCurrency(zone.preferredUsd, locale) })}
                </button>
              ))}
          </div>
        ) : null}
    </div>
  );
}

export function TicketSummary({ rows }: { rows: TradeTicketModel["summary"] }) {
  return (
    <div className="space-y-1.5">
      {rows.map((row) => <RouteRow key={row.label} label={row.label} value={row.value} />)}
    </div>
  );
}

export function TicketError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div className="mt-3 flex gap-2 rounded-[16px] border border-error-border bg-error-surface p-3 text-xs leading-5 text-error">
      <CircleAlertIcon className="mt-0.5 shrink-0" color="currentColor" size={14} strokeWidth={1.5} />
      <span>{message}</span>
    </div>
  );
}

export function TicketOpenOrders({ ticket }: { ticket: TradeTicketModel }) {
  const { locale, t } = useI18n();
  if (!ticket.openOrders.length) return null;
  return (
    <div className="mt-4 space-y-2 rounded-[18px] border border-border p-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
        {t("ticket.openOrders")}
      </p>
      {ticket.openOrders.map((order) => (
        <div className="flex items-center justify-between gap-3 text-xs" key={order.orderKey}>
          <div>
            <p className="font-semibold">
              {t(order.side === "buy" ? "ticket.orderBuyAt" : "ticket.orderSellAt", { price: formatCurrency(order.limitPriceUsd, locale) })}
            </p>
            <p className="text-muted">{formatCurrency(order.amountUsd, locale)}</p>
          </div>
          <Button
            disabled={ticket.cancelDisabled}
            onClick={() => ticket.requestCancel(order.orderKey)}
            size="sm"
            variant="secondary"
          >
            {t("ticket.cancel")}
          </Button>
        </div>
      ))}
    </div>
  );
}

export function TicketCta({ cta, onClick }: { cta: TradeTicketModel["cta"]; onClick: () => void }) {
  const { t } = useI18n();
  const Icon = cta.icon === "wallet" ? WalletCardsIcon : ArrowLeftRightIcon;
  return (
    <Button className="mt-3 h-9 w-full rounded-[14px]" disabled={cta.disabled} onClick={onClick} variant="primary">
      {cta.busyLabel ? (
        <>
          <LoaderCircleIcon className="animate-spin" color="currentColor" size={16} strokeWidth={1.5} />
          {t(cta.busyLabel)}
        </>
      ) : (
        <>
          <Icon color="currentColor" size={16} strokeWidth={1.5} />
          {t(cta.label)}
        </>
      )}
    </Button>
  );
}
