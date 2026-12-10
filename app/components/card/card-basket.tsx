"use client";

import { ShoppingBasket } from "lucide-react";
import dynamic from "next/dynamic";
import { BasketExecutionReview } from "@/components/agent/agent-action-review";
import { Button } from "@/components/ui/button";
import { useCardBasket, type BasketViewer } from "@/hooks/use-card-basket";
import { useT } from "@/i18n/i18n";
import type { XCard } from "@/types/x-card";
import { AddMoney, CardBasketSheet, Dropped } from "./card-basket-sheet";

// The app shell's Add money dialog; card pages sit outside the shell, so the basket brings its own.
const DepositModal = dynamic(() => import("@/components/portfolio/deposit-dashboard").then((mod) => mod.DepositModal), { ssr: false });

/**
 * "Build a basket from these stocks", below the card. The sheet sets the stocks and
 * amount; the server builds the basket; the shared basket review then prepares and
 * signs each stock in turn.
 */
export function CardBasket({ card, viewer, className }: { card: XCard; viewer: BasketViewer; className?: string }) {
  const t = useT();
  const state = useCardBasket(card, viewer);
  return (
    <div className={className}>
      <Button className="w-full" onClick={state.openSheet} shape="pill" size="xl" variant="white">
        <ShoppingBasket aria-hidden className="size-4" /> {t("card.basket.open")}
      </Button>
      {state.sheetOpen ? <CardBasketSheet state={state} /> : null}
      {state.reviewing ? (
        <BasketExecutionReview
          basket={state.reviewing}
          note={
            <div className="mb-4 space-y-2">
              <Dropped state={state} />
              <AddMoney state={state} />
              <p className="text-xs text-muted">{t("card.basket.notRecommendation")}</p>
            </div>
          }
          onClose={state.closeReview}
        />
      ) : null}
      {state.depositOpen ? <DepositModal /> : null}
    </div>
  );
}
