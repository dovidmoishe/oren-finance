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

export type TicketProblem = "ticket.noRoute" | "ticket.amountPositive" | "ticket.insufficientCash" | "ticket.insufficientStock";

/** Why the ticket cannot trade as typed, as a message key, or undefined when it can. */
export function ticketProblem(input: {
  tradableRoutes: number;
  side: TradeSide;
  amount: string;
  /** Unknown cash never blocks a buy; the server checks the balance. */
  cashBalance?: number;
  stockBalance: number;
}): TicketProblem | undefined {
  const amount = parsePositive(input.amount);
  if (input.tradableRoutes === 0) return "ticket.noRoute";
  if (amount === undefined) return "ticket.amountPositive";
  if (input.side === "buy" && typeof input.cashBalance === "number" && amount > input.cashBalance) return "ticket.insufficientCash";
  if (input.side === "sell" && amount > input.stockBalance) return "ticket.insufficientStock";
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

/** Where the quote stands, for the route and minimum-received rows. */
export type QuoteStatus = "quoted" | "fetching" | "noLiveRoute" | "waiting";

export function quoteStatus(input: { hasQuote: boolean; isLoading: boolean; liveRouteUnavailable: boolean }): QuoteStatus {
  if (input.hasQuote) return "quoted";
  if (input.isLoading) return "fetching";
  if (input.liveRouteUnavailable) return "noLiveRoute";
  return "waiting";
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
    | "ticket.signIn"
    | "ticket.signInUnavailable"
    | "ticket.reviewLimit"
    | "ticket.updatingQuote"
    | "ticket.reviewQuote"
    | "ticket.getQuote";
  /** Shown with a spinner instead of the label while work is in flight. */
  busyLabel?: "ticket.buildingLimit" | "ticket.updatingQuote" | "ticket.loadingQuote";
  icon: "wallet" | "trade";
  disabled: boolean;
  action: TicketCtaAction;
};

/** The ticket's main button: its label, whether it is enabled and what a click does. */
export function ticketCta(input: TicketCtaInput): TicketCta {
  const hasWallet = input.connected && input.hasWallet;
  const label: TicketCta["label"] = !input.authReady
    ? "ticket.restoring"
    : !hasWallet
      ? input.authenticated
        ? input.authHasError ? "ticket.retryWallet" : "ticket.preparingWallet"
        : input.authConfigured ? "ticket.signIn" : "ticket.signInUnavailable"
      : input.orderMode === "limit"
        ? "ticket.reviewLimit"
        : input.isRefreshingQuote
          ? "ticket.updatingQuote"
          : input.hasActiveQuote
            ? "ticket.reviewQuote"
            : "ticket.getQuote";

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

  return { label, busyLabel, icon: input.connected ? "trade" : "wallet", disabled, action };
}
