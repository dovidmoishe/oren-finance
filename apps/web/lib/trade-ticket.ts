import type { QuoteResponse, TradeSide } from "@/types";

/**
 * The trade ticket's decisions as plain functions: what the user typed, what
 * blocks the trade, what the estimate is, and what the main button says and
 * does. The ticket hook feeds them state; they never read the clock or stores.
 */

export type OrderMode = "market" | "limit";

/** A typed number, or undefined when it is not a positive finite amount. */
export function parsePositive(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * The typed amount carried across a Buy/Sell switch. A buy is typed in dollars and a sell in
 * shares, so $25 on Buy becomes the shares $25 buys at the live price, never 25 shares. Shares
 * keep 6 decimals and dollars 2; without a price or a valid amount the field starts empty.
 */
export function amountForSide(input: { amount: string; to: TradeSide; priceUsd?: number }): string {
  const amount = parsePositive(input.amount);
  const price = input.priceUsd;
  if (amount === undefined || price === undefined || !Number.isFinite(price) || price <= 0) return "";
  const converted = input.to === "sell" ? amount / price : amount * price;
  const rounded = Number(converted.toFixed(input.to === "sell" ? 6 : 2));
  return rounded > 0 ? String(rounded) : "";
}

export type TicketProblem = "ticket.noRoute" | "ticket.amountPositive" | "ticket.insufficientCash" | "ticket.insufficientStock";

/** Why the ticket cannot trade as typed, as a message key, or undefined when it can. */
export function ticketProblem(input: {
  tradableRoutes: number;
  side: TradeSide;
  amount: string;
  /** Unknown cash never blocks a buy; the server checks the balance. */
  cashBalance?: number;
  /** Unknown holdings (signed out, or the portfolio still loading) never block a sell. */
  stockBalance?: number;
}): TicketProblem | undefined {
  const amount = parsePositive(input.amount);
  if (input.tradableRoutes === 0) return "ticket.noRoute";
  if (amount === undefined) return "ticket.amountPositive";
  if (input.side === "buy" && typeof input.cashBalance === "number" && amount > input.cashBalance) return "ticket.insufficientCash";
  if (input.side === "sell" && typeof input.stockBalance === "number" && amount > input.stockBalance) return "ticket.insufficientStock";
  return undefined;
}

/**
 * What the market order is expected to return: the quote's output when one
 * matches, otherwise a price estimate. Without a price the estimate is unknown,
 * not zero.
 */
export function estimateReceive(input: { quote?: QuoteResponse; priceUsd?: number; side: TradeSide; amount: string }) {
  if (input.quote) return input.quote.outputAmount;
  if (!input.priceUsd) return undefined;
  const amount = parsePositive(input.amount) ?? 0;
  return input.side === "buy" ? amount / input.priceUsd : amount * input.priceUsd;
}

/** What a limit order returns if it fills at the limit price, or undefined while either field is invalid. */
export function limitEstimate(input: { side: TradeSide; amount: string; limitPrice: string }) {
  const amount = parsePositive(input.amount);
  const price = parsePositive(input.limitPrice);
  if (amount === undefined || price === undefined) return undefined;
  return input.side === "buy" ? amount / price : amount * price;
}

/** Matches the API's venue-neutral "No swap routes" and the older "No Jupiter routes". */
export function isNoRouteError(message?: string) {
  return /no (swap |jupiter )?routes/.test(message?.toLowerCase() ?? "");
}

/** A quote is live until its expiry; an expired one is re-quoted. */
export function quoteIsLive(quote: QuoteResponse | undefined, now: number) {
  return Boolean(quote && new Date(quote.expiresAt).getTime() > now);
}

export type TicketCtaInput = {
  executionEnabled: boolean;
  authReady: boolean;
  authConfigured: boolean;
  authenticated: boolean;
  authHasError: boolean;
  /** Names the action on the button: "Buy NVDA", "Sign in to sell". */
  side: TradeSide;
  connected: boolean;
  hasWallet: boolean;
  orderMode: OrderMode;
  hasActiveQuote: boolean;
  hasProblem: boolean;
  limitPriceIsValid: boolean;
  isLoading: boolean;
  isRefreshingQuote: boolean;
  limitBusy: boolean;
};

export type TicketCtaAction = "createWallet" | "signIn" | "proposeLimit" | "openReview" | "requestQuote";

export type TicketCta = {
  label:
    | "ticket.restoring"
    | "ticket.retryWallet"
    | "ticket.preparingWallet"
    | "ticket.signInToBuy"
    | "ticket.signInToSell"
    | "ticket.signInUnavailable"
    | "ticket.reviewLimit"
    | "ticket.updatingQuote"
    | "ticket.buyTicker"
    | "ticket.sellTicker";
  /** Shown with a spinner instead of the label while work is in flight. */
  busyLabel?: "ticket.buildingLimit" | "ticket.updatingQuote" | "ticket.loadingQuote";
  disabled: boolean;
  action: TicketCtaAction;
};

/**
 * The ticket's main button: its label, whether it is enabled and what a click does.
 * A market order reads "Buy NVDA" whether it still needs a quote or already has one:
 * either way the click opens the review, and nothing is signed without it.
 */
export function ticketCta(input: TicketCtaInput): TicketCta {
  const hasWallet = input.connected && input.hasWallet;
  const label: TicketCta["label"] = !input.authReady
    ? "ticket.restoring"
    : !hasWallet
      ? input.authenticated
        ? input.authHasError ? "ticket.retryWallet" : "ticket.preparingWallet"
        : !input.authConfigured
          ? "ticket.signInUnavailable"
          : input.side === "buy" ? "ticket.signInToBuy" : "ticket.signInToSell"
      : input.orderMode === "limit"
        ? "ticket.reviewLimit"
        : input.isRefreshingQuote
          ? "ticket.updatingQuote"
          : input.side === "buy" ? "ticket.buyTicker" : "ticket.sellTicker";

  const busyLabel: TicketCta["busyLabel"] = input.limitBusy
    ? "ticket.buildingLimit"
    : input.isRefreshingQuote
      ? "ticket.updatingQuote"
      : input.isLoading
        ? "ticket.loadingQuote"
        : undefined;

  const disabled =
    !input.executionEnabled ||
    !input.authReady ||
    !input.authConfigured ||
    (input.authenticated && !hasWallet && !input.authHasError) ||
    (input.connected
      ? input.hasProblem ||
        input.isLoading ||
        input.isRefreshingQuote ||
        input.limitBusy ||
        (input.orderMode === "limit" && !input.limitPriceIsValid)
      : false);

  const action: TicketCtaAction = !hasWallet
    ? input.authenticated ? "createWallet" : "signIn"
    : input.orderMode === "limit"
      ? "proposeLimit"
      : input.hasActiveQuote && !input.isRefreshingQuote
        ? "openReview"
        : "requestQuote";

  return { label, busyLabel, disabled, action };
}
