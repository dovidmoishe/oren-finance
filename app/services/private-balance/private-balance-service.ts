import { apiRequest } from "../api-client";

export type PrivateBalanceStatus = {
  enabled: boolean;
  network: "mainnet";
  /** The Privy app and user the link statement must name. */
  appId: string | null;
  userId: string | null;
  /** The private account this wallet opened before, once linked. */
  privateAddress: string | null;
};

const headers = (token: string | null) => {
  if (!token) throw new Error("Sign in again to use your private balance.");
  return { Authorization: `Bearer ${token}` };
};

export function getPrivateBalanceStatus(wallet: string, token: string | null) {
  return apiRequest<PrivateBalanceStatus>(`/private-balance/status/${wallet}`, { headers: headers(token) });
}

export function linkPrivateAccount(
  wallet: string,
  proof: { message: string; signature: string },
  token: string | null,
) {
  return apiRequest<{ privateAddress: string }>("/private-balance/link", {
    method: "POST",
    body: { wallet, ...proof },
    headers: headers(token),
  });
}
