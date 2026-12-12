import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CardBasketPage } from "@/components/card/card-basket-page";
import { cardBasketPath, cardPath } from "@/lib/x-card";
import { fetchCard } from "@/lib/x-card-server";

export const metadata: Metadata = { title: "Build a basket" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await fetchCard(id);
  if (card === null) notFound();
  // Unavailable for now: the card page explains that and offers a refresh.
  if (!card) redirect(cardPath(id));
  // A replaced card's link builds from the account's current card.
  if (card.id !== id) redirect(cardBasketPath(card.id));
  return <CardBasketPage card={card} />;
}
