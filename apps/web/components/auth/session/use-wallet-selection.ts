import { useCallback, useState } from "react";
import type { WalletSelection } from "@/services/wallet-selection";

const SELECTION_KEY = "oren.active-wallet.v1";

function readSelection(): WalletSelection | undefined {
  if (typeof window === "undefined") return;
  try {
    const value = JSON.parse(window.localStorage.getItem(SELECTION_KEY) ?? "null");
    if (value && typeof value.userId === "string" && typeof value.address === "string") return value;
  } catch {
    /* Storage is optional; ownership still comes from Privy. */
  }
}

/**
 * The wallet the visitor chose for this account, remembered on this device.
 * It is only a preference: Privy's linked accounts decide what it may be.
 */
export function useWalletSelection() {
  const [selection, setSelection] = useState<WalletSelection | undefined>(readSelection);
  const rememberSelection = useCallback((next: WalletSelection) => {
    setSelection(next);
    try {
      window.localStorage.setItem(SELECTION_KEY, JSON.stringify(next));
    } catch {
      /* Selection remains usable for this session without storage. */
    }
  }, []);
  return { selection, rememberSelection };
}
