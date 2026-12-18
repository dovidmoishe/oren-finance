"use client";

import { useId } from "react";
import { Card } from "@/components/ui";
import { useTradeTicket } from "@/hooks/use-trade-ticket";
import type { LimitZone, StockDetail } from "@/types";
import { CancelOrderReviewModal } from "./cancel-order-review-modal";
import { LimitOrderReviewModal } from "./limit-order-review-modal";
import { MarketSessionNotice } from "./market-session-notice";
import { LimitOrderToggle, OrderControls } from "./order-controls";
import { QuoteReviewModal } from "./quote-review-modal";
import { TicketAmounts, TicketCta, TicketDetails, TicketError, TicketLimitFields, TicketOpenOrders } from "./trade-ticket-sections";

interface StockTradeTicketProps {
  stock: StockDetail;
  limitZones?: LimitZone[];
  onConfirmed?: () => Promise<void> | void;
}

export function StockTradeTicket({ stock, limitZones, onConfirmed }: StockTradeTicketProps) {
  const limitFieldsId = useId();
  const ticket = useTradeTicket({ stock, limitZones, onConfirmed });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Card className="flex h-full min-h-0 flex-col overflow-hidden p-3">
        <OrderControls side={ticket.side} onSideChange={ticket.changeSide} />
        <TicketAmounts ticket={ticket} />
        <LimitOrderToggle
          limit={ticket.orderMode === "limit"}
          limitFieldsId={limitFieldsId}
          onLimitChange={(enabled) => ticket.changeMode(enabled ? "limit" : "market")}
        />
        <TicketLimitFields id={limitFieldsId} ticket={ticket} />

        <div className="mt-auto flex flex-col pt-3">
          <MarketSessionNotice className="mb-3" session={ticket.marketSession} />
          <TicketDetails rows={ticket.summary} />
          <TicketError message={ticket.errorShown} />
          <TicketOpenOrders ticket={ticket} />
          <TicketCta cta={ticket.cta} onClick={ticket.runCta} ticker={ticket.stock.ticker} />
        </div>
      </Card>

      <QuoteReviewModal {...ticket.quoteReview} />
      <LimitOrderReviewModal {...ticket.limitReview} />
      {ticket.cancelReview ? <CancelOrderReviewModal {...ticket.cancelReview} /> : null}
    </div>
  );
}
