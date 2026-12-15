"use client";

import { useMutation } from "@tanstack/react-query";
import { createXCardBasket } from "@/services/x-card-basket-service";
import type { CreateXCardBasketRequest } from "@/types/x-card";

type TokenGetter = () => Promise<string | null>;

/** Builds a basket from a card for review. Nothing is signed, but it is never retried. */
export function useCreateXCardBasket(cardId: string, getAccessToken: TokenGetter) {
  return useMutation({
    mutationFn: (request: CreateXCardBasketRequest) => createXCardBasket(getAccessToken, cardId, request),
    retry: false,
  });
}
