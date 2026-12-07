import { apiRequest } from "./api-client";

export type PriceAlert = {
  id: string;
  variant: string;
  direction: "above" | "below";
  target: string;
  state: "active" | "triggered" | "failed";
};

export type PriceAlertList = { enabled: boolean; variants: string[]; alerts: PriceAlert[] };

export type NewPriceAlert = { assetId: string; mint: string; direction: PriceAlert["direction"]; target: string };

type TokenProvider = () => Promise<string | null>;

async function bearer(getAccessToken: TokenProvider) {
  const token = await getAccessToken();
  if (!token) throw new Error("Sign in to manage price alerts");
  return { Authorization: `Bearer ${token}` };
}

/** The account's alerts for one stock, and which of its tokens can carry one. */
export async function listPriceAlerts(getAccessToken: TokenProvider, assetId: string, signal?: AbortSignal) {
  const headers = await bearer(getAccessToken);
  signal?.throwIfAborted();
  return apiRequest<PriceAlertList>("/me/price-alerts", { query: { assetId }, signal, cache: "no-store", headers });
}

export async function createPriceAlert(getAccessToken: TokenProvider, alert: NewPriceAlert) {
  return apiRequest<unknown>("/me/price-alerts", { method: "POST", body: alert, cache: "no-store", headers: await bearer(getAccessToken) });
}

export async function deletePriceAlert(getAccessToken: TokenProvider, id: string) {
  return apiRequest<unknown>(`/me/price-alerts/${encodeURIComponent(id)}`, {
    method: "DELETE",
    cache: "no-store",
    headers: await bearer(getAccessToken),
  });
}
