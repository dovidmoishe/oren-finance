import type { WrappedAddressResponse, WrappedKind } from "@/types/wrapped";
import { apiRequest } from "./api-client";

/** Starts Wrapped for a pasted address. The wallet stays in the JSON body. */
export async function startWrappedByAddress(wallet: string) {
  return apiRequest<WrappedAddressResponse>("wrapped/address", {
    method: "POST",
    cache: "no-store",
    body: { wallet },
  });
}

/** Read-only progress for a lookup token. Does not send the wallet. */
export async function readWrappedByAddress(token: string, kind?: WrappedKind, signal?: AbortSignal) {
  return apiRequest<WrappedAddressResponse>(`wrapped/address/${encodeURIComponent(token)}`, {
    cache: "no-store",
    signal,
    query: { kind },
  });
}

