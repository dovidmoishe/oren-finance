import type { WrappedAddressResponse, WrappedKind, WrappedStatusResponse } from "@/types/wrapped";
import { apiRequest } from "./api-client";

type TokenGetter = () => Promise<string | null>;

async function authorization(getAccessToken: TokenGetter) {
  const token = await getAccessToken();
  if (!token) throw new Error("Sign in with your wallet first.");
  return { Authorization: `Bearer ${token}` };
}

function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

/** Starts reading the wallet's year, or returns the Wrapped it already has. */
export async function startWrapped(getAccessToken: TokenGetter, wallet: string) {
  return apiRequest<WrappedStatusResponse>("wrapped", {
    method: "POST",
    cache: "no-store",
    body: { wallet, timeZone: timeZone() },
    headers: await authorization(getAccessToken),
  });
}

export async function getMyWrapped(getAccessToken: TokenGetter, wallet: string, signal?: AbortSignal) {
  return apiRequest<WrappedStatusResponse>("wrapped/me", {
    cache: "no-store",
    signal,
    query: { wallet, timeZone: timeZone() },
    headers: await authorization(getAccessToken),
  });
}

/** Starts Wrapped for a pasted address. No wallet connection. */
export async function startWrappedByAddress(wallet: string) {
  return apiRequest<WrappedAddressResponse>("wrapped/address", {
    method: "POST",
    cache: "no-store",
    body: { wallet, timeZone: timeZone() },
  });
}

/** Progress, or one kind, for an address already counted against this network's limit. */
export async function lookupWrapped(wallet: string, kind?: WrappedKind, signal?: AbortSignal) {
  return apiRequest<WrappedAddressResponse>("wrapped/address", {
    cache: "no-store",
    signal,
    query: { wallet, timeZone: timeZone(), kind },
  });
}

/** Switches the Wrapped between stocks and crypto; returns it ready to play. */
export async function setWrappedKind(getAccessToken: TokenGetter, id: string, kind: WrappedKind) {
  return apiRequest<WrappedStatusResponse>(`wrapped/${encodeURIComponent(id)}`, {
    method: "PATCH",
    cache: "no-store",
    body: { kind },
    headers: await authorization(getAccessToken),
  });
}

