"use client";

import {
  ChevronDown as ChevronDownIcon,
  CircleAlert as CircleAlertIcon,
  LoaderCircle as LoaderCircleIcon,
} from "lucide-react";
import { Button, formatCurrency } from "@/components/ui";
import type { TradeTicketModel } from "@/hooks/use-trade-ticket";
import { useI18n } from "@/i18n/i18n";

/** One-tap buy amounts in dollars. They only fill the amount; the quote and review still follow. */
export const PRESET_AMOUNTS = [10, 25, 50, 100] as const;

/** What the order spends, preset buy amounts, and roughly what it returns. */
export function TicketAmounts({ ticket }: { ticket: TradeTicketModel }) {
  const { locale, t } = useI18n();
  const { input, output } = ticket.amounts;
  const buying = ticket.side === "buy";
  return (
    <div className="space-y-3">
      <div className="rounded-[16px] border border-border bg-panel-subtle px-3 py-2.5 focus-within:border-border-strong">
        <div className="flex min-h-6 items-center justify-between gap-3 text-[13px] text-muted">
          <span>{input.label}</span>
          <span className="flex min-w-0 items-center gap-2">
            {input.available ? <span className="truncate">{input.available}</span> : null}
            {buying ? null : (
              <button
                className="rounded-full px-2 py-0.5 font-medium text-foreground hover:bg-panel focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-40"
                disabled={input.maxDisabled}
                onClick={input.fillMax}
                type="button"
              >
                {t("ticket.max")}
              </button>
            )}
          </span>
        </div>
        <div className="mt-1 flex items-baseline gap-1 font-money text-2xl font-semibold tabular-nums">
          {buying ? <span aria-hidden="true" className="text-muted">$</span> : null}
          <input
            aria-label={t("ticket.amountLabel", { symbol: input.symbol })}
            className="min-w-0 flex-1 bg-transparent font-money! tabular-nums! outline-none placeholder:text-muted-2"
            inputMode="decimal"
            onChange={(event) => ticket.changeAmount(event.target.value)}
            placeholder="0"
            value={ticket.amount}
          />
          {buying ? null : <span className="text-sm font-medium text-muted">{input.symbol}</span>}
        </div>
      </div>

      {buying ? (
        <div aria-label={t("ticket.presets")} className="grid grid-cols-4 gap-1.5" role="group">
          {PRESET_AMOUNTS.map((preset) => (
            <button
              aria-pressed={ticket.amount === String(preset)}
              className="h-8 rounded-full border border-border text-[13px] font-medium text-muted transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus aria-pressed:border-foreground aria-pressed:text-foreground pointer-coarse:h-10"
              key={preset}
              onClick={() => ticket.changeAmount(String(preset))}
              type="button"
            >
              {formatCurrency(preset, locale, 0)}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted">{output.label}</span>
        <span className="truncate font-money font-medium tabular-nums">{output.value}</span>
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
          <div className="flex items-center justify-between text-[13px] text-muted">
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
                  className="rounded-full bg-panel px-3 py-1.5 text-[13px] font-semibold shadow-sm ring-1 ring-border"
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

/** Route, minimum received, rate and fee, folded away until asked for. */
export function TicketDetails({ rows }: { rows: TradeTicketModel["summary"] }) {
  const { t } = useI18n();
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-1 text-[13px] text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        {t("ticket.details")}
        <ChevronDownIcon aria-hidden="true" className="transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" size={16} strokeWidth={1.5} />
      </summary>
      <dl className="mt-1.5 space-y-1.5 pb-1">
        {rows.map((row) => (
          <div className="flex items-center justify-between gap-4 text-[13px]" key={row.label}>
            <dt className="text-muted">{row.label}</dt>
            <dd className="text-right font-money font-medium tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function TicketError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div className="mt-3 flex gap-2 rounded-[16px] border border-error-border bg-error-surface p-3 text-[13px] leading-5 text-error">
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
      <p className="text-[13px] font-medium text-muted">{t("ticket.openOrders")}</p>
      {ticket.openOrders.map((order) => (
        <div className="flex items-center justify-between gap-3 text-[13px]" key={order.orderKey}>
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

export function TicketCta({ cta, ticker, onClick }: { cta: TradeTicketModel["cta"]; ticker: string; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <Button className="mt-3 h-9 w-full rounded-[14px]" disabled={cta.disabled} onClick={onClick} variant="primary">
      {cta.busyLabel ? (
        <>
          <LoaderCircleIcon className="animate-spin" color="currentColor" size={16} strokeWidth={1.5} />
          {t(cta.busyLabel)}
        </>
      ) : t(cta.label, { ticker })}
    </Button>
  );
}
