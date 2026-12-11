"use client";

import { ShoppingBasket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/i18n";
import { cardBasketPath } from "@/lib/x-card";

/** "Build a basket from these stocks", below a shared card: it opens the basket builder inside the app. */
export function CardBasketLink({ cardId, className }: { cardId: string; className?: string }) {
  const t = useT();
  return (
    <Button className={className} href={cardBasketPath(cardId)} shape="pill" size="xl" variant="white">
      <ShoppingBasket aria-hidden className="size-4" /> {t("card.basket.open")}
    </Button>
  );
}
