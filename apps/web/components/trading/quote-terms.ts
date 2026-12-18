import { formatCurrency, formatNumber, MISSING_VALUE } from "../ui/utils";
import { formatQuotedRoute } from "@/services/route-label";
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

/**
 * The ticket's details, each exactly as the server quoted it. Before a quote,
 * and for any term the quote leaves out, the value is "—", never a stand-in.
 */
export function quoteDetailValues(quote: QuoteResponse | undefined, locale: string) {
  if (!quote) return { route: MISSING_VALUE, minimumReceived: MISSING_VALUE, rate: MISSING_VALUE, networkFee: MISSING_VALUE };
  const price = formatCurrency(quote.estimatedPriceUsd, locale);
  return {
    route: formatQuotedRoute(quote.provider, quote.variant.symbol),
    minimumReceived: formatMinimumReceived(quote, locale),
    // The price of one stock token, on a buy and a sell alike.
    rate: price === MISSING_VALUE ? MISSING_VALUE : `1 ${quote.variant.symbol} ≈ ${price}`,
    networkFee: formatCurrency(quote.networkFeeUsd, locale, 4),
  };
}
