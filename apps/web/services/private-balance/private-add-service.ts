import { apiRequest } from "../api-client";
import {
  forgetApproval,
  getPendingServerApprovals,
  getServerApproval,
  pendingApprovals,
  type TradeApproval,
} from "../approval-service";

export const PRIVATE_ADD_KIND = "private_add";
const USDC_DECIMALS = 6;

/** A USDC amount typed by a person, in base units; undefined when it is not a positive amount with up to six decimals. */
export function usdcToAtomic(text: string): bigint | undefined {
  const value = text.trim();
  if (value.length > 20 || !/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(value)) return undefined;
  const [whole, fraction = ""] = value.split(".");
  const raw = BigInt(whole + fraction.padEnd(USDC_DECIMALS, "0"));
  return raw > BigInt(0) ? raw : undefined;
}

/** Base units as a plain decimal, without trailing zeros. */
export function atomicToUsdc(atomic: string | bigint): string {
  const digits = atomic.toString().padStart(USDC_DECIMALS + 1, "0");
  const fraction = digits.slice(-USDC_DECIMALS).replace(/0+$/, "");
  return digits.slice(0, -USDC_DECIMALS) + (fraction ? `.${fraction}` : "");
}

/** Step one of adding money. The server builds the transaction; the shared approval calls finish it. */
export function preparePrivateAdd(input: { wallet: string; amount: string; requestId: string }, token: string | null) {
  if (!token) throw new Error("Sign in again before adding money.");
  return apiRequest<TradeApproval>("/private-balance/add/prepare", {
    method: "POST",
    body: input,
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
}

/** An add that was approved but whose answer was lost. It must be resolved before another is prepared. */
export async function recoverPrivateAdd(wallet: string, token: string | null) {
  const ids = [...new Set(pendingApprovals().filter((item) => item.wallet === wallet).map((item) => item.id))];
  const [remote, local] = await Promise.all([
    getPendingServerApprovals(wallet, token),
    Promise.all(ids.map((id) => getServerApproval(id, token))),
  ]);
  for (const row of local) {
    if (row.wallet === wallet && row.kind === PRIVATE_ADD_KIND && ["confirmed", "failed"].includes(row.status)) forgetApproval(row.id);
  }
  return [...local, ...remote].find(
    (row) => row.wallet === wallet && row.kind === PRIVATE_ADD_KIND && !["confirmed", "failed"].includes(row.status),
  );
}
