"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { BasketExecutionReview } from "@/components/agent/agent-action-review";
import { TradingCard } from "@/components/card/trading-card";
import { useCardBasket } from "@/hooks/use-card-basket";
import { useT } from "@/i18n/i18n";
import { cardPath } from "@/lib/x-card";
import type { XCard } from "@/types/x-card";
import { AddMoney, CardBasketPanel, Dropped } from "./card-basket-panel";

/**
 * "Build a basket from these stocks", inside the app. A shared card links here, so the
 * basket is built, reviewed and signed in the app shell with its own sign-in and Add money.
 */
export function CardBasketPage({ card }: { card: XCard }) {
  const t = useT();
  const state = useCardBasket(card);
  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 py-6 sm:px-6 lg:py-10">
      <Link
        className="inline-flex min-h-10 items-center gap-1.5 text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus"
        href={cardPath(card.id)}
      >
        <ArrowLeft aria-hidden size={15} /> {t("card.basket.back", { username: card.username })}
      </Link>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:gap-12">
        <section aria-labelledby="card-basket-title" className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl" id="card-basket-title">
            {t("card.basket.title")}
          </h1>
          {/* Once built, the basket describes itself. */}
          {state.basket ? null : <p className="mt-2 max-w-prose text-sm leading-6 text-muted">{state.thesis}</p>}
          <div className="mt-6 rounded-3xl border border-border bg-panel p-5 sm:p-6">
            <CardBasketPanel state={state} />
          </div>
          <p className="mt-4 text-center text-xs text-muted">{t("card.basket.notRecommendation")}</p>
        </section>
        <aside className="max-lg:hidden">
          <TradingCard card={card} className="mx-auto lg:sticky lg:top-24" />
        </aside>
      </div>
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
    </div>
  );
}
