import { formatNumber, MISSING_VALUE } from "../ui/utils";
import type { QuoteResponse } from "@/types";

/**
 * The minimum the swap may return, exactly as the server enforces it. The UI
 * never works it out from the slippage; a quote without it shows "—".
 */
export function formatMinimumReceived(quote: Pick<QuoteResponse, "minimumOutputAmount" | "outputSymbol">, locale: string) {
  return typeof quote.minimumOutputAmount === "number" && Number.isFinite(quote.minimumOutputAmount)
    ? `${formatNumber(quote.minimumOutputAmount, locale, 6)} ${quote.outputSymbol}`
    : MISSING_VALUE;
}
