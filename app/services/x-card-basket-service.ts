import { parseXCardBasketResponse } from "@/lib/x-card-basket";
import type { CreateXCardBasketRequest, CreateXCardBasketResponse } from "@/types/x-card";
import { ApiError, apiRequest } from "./api-client";

type TokenGetter = () => Promise<string | null>;

/**
 * Builds a basket from a card's stocks for the signed-in account. Nothing is signed:
 * the legs are prepared and signed one by one afterwards, as for any basket.
 */
export async function createXCardBasket(getAccessToken: TokenGetter, cardId: string, request: CreateXCardBasketRequest): Promise<CreateXCardBasketResponse> {
  const token = await getAccessToken();
  // Read as an expired sign-in, like the API's own 401.
  if (!token) throw new ApiError("Sign in to build a basket.", 401);
  return parseXCardBasketResponse(
    await apiRequest<unknown>(`x-card/${encodeURIComponent(cardId)}/basket`, {
      method: "POST",
      cache: "no-store",
      body: request,
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
}
