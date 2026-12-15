"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useWallet } from "@/components/auth/wallet-context";
import { formatCurrency, formatNumber } from "@/components/ui";
import { useOpenLimitOrdersQuery } from "@/hooks/queries/limit-orders";
import { usePortfolioQuery } from "@/hooks/queries/portfolio";
import { useAutoQuote } from "@/hooks/use-auto-quote";
import { useLimitOrderExecution } from "@/hooks/use-limit-order-execution";
import { useQuoteExecution } from "@/hooks/use-quote-execution";
import { useQuoteRefresh } from "@/hooks/use-quote-refresh";
import { useI18n } from "@/i18n/i18n";
import { LIMIT_ORDER_SLIPPAGE_BPS, MARKET_QUOTE_SLIPPAGE_BPS } from "@/lib/constants";
import { queryKeys } from "@/lib/query/keys";
import { quoteMatchesTicket } from "@/lib/quote-matching";
import {
  estimateReceive,
  isNoRouteError,
  limitEstimate,
  parsePositive,
  quoteStatus,
  ticketCta,
  ticketProblem,
  type OrderMode,
} from "@/lib/trade-ticket";
import { financialExecutionEnabled } from "@/services/environment";
import { proposeLimitOrder } from "@/services";
import { formatQuotedRoute } from "@/services/route-label";
import { useExecutionStore } from "@/store";
import { formatMinimumReceived } from "@/components/trading/quote-terms";
import type { LimitOrderProposal, LimitZone, QuoteResponse, StockDetail, TradeSide } from "@/types";

/**
 * Everything the stock trade ticket decides: the typed order, its validation,
 * the market quote and limit proposal flows, and the strings each section
 * shows. The ticket component only renders what this returns.
 */
export function useTradeTicket({
  stock,
  limitZones,
  onConfirmed,
}: {
  stock: StockDetail;
  limitZones?: LimitZone[];
  onConfirmed?: () => Promise<void> | void;
}) {
  const { publicKey, connected } = useWallet();
  const auth = useOrenAuth();
  const { locale, t } = useI18n();
  const { authenticated, error: walletError, open: openSignIn } = auth;
  const wallet = publicKey?.toBase58();
  const queryClient = useQueryClient();
  const { data: portfolio } = usePortfolioQuery(wallet);
  const quote = useExecutionStore((state) => state.quote);
  const quoteIntent = useExecutionStore((state) => state.lastQuoteIntent);
  const prepared = useExecutionStore((state) => state.prepared);
  const isLoading = useExecutionStore((state) => state.isLoading);
  const isRefreshingQuote = useExecutionStore((state) => state.isRefreshingQuote);
  const quoteTrade = useExecutionStore((state) => state.quoteTrade);
  const resetTrade = useExecutionStore((state) => state.resetTrade);
  const seedQuote = useExecutionStore((state) => state.seedQuote);
  const { data: openOrders = [] } = useOpenLimitOrdersQuery(wallet, stock);
  const refreshOpenOrders = useCallback(async () => {
    if (wallet) await queryClient.invalidateQueries({ queryKey: queryKeys.wallet.limitOrders(wallet) });
  }, [queryClient, wallet]);
  const market = useQuoteExecution(onConfirmed);
  const {
    confirmation,
    error: executionError,
    flowStatus,
    resetFeedback,
    setError: setLocalError,
    setFlowStatus,
  } = market;
  const limit = useLimitOrderExecution(useCallback(async () => {
    await refreshOpenOrders();
    await onConfirmed?.();
  }, [onConfirmed, refreshOpenOrders]));
  const { error: limitError, resetFeedback: resetLimitFeedback } = limit;
  const refresh = useQuoteRefresh({ enabled: Boolean(connected && wallet), flowStatus });

  const [orderMode, setOrderMode] = useState<OrderMode>("market");
  const [side, setSide] = useState<TradeSide>("buy");
  const [amount, setAmount] = useState("100");
  const [limitPrice, setLimitPrice] = useState(() => {
    const buyZone = limitZones?.find((zone) => zone.side === "buy");
    return buyZone ? String(buyZone.preferredUsd) : "";
  });
  const [reviewOpen, setReviewOpen] = useState(false);
  const [limitProposal, setLimitProposal] = useState<LimitOrderProposal>();
  const [limitReviewOpen, setLimitReviewOpen] = useState(false);
  const [cancelReviewKey, setCancelReviewKey] = useState<string>();
  const [limitBusy, setLimitBusy] = useState(false);

  const tradableRoutes = stock.variants.filter((variant) => variant.tradable).length;
  const position = useMemo(
    () => portfolio?.positions.find((item) => item.assetId === stock.assetId || item.ticker === stock.ticker),
    [portfolio?.positions, stock.assetId, stock.ticker],
  );
  const cashBalance = portfolio?.cashValueUsd;
  const stockBalance = position?.availableQuantity ?? 0;
  const parsedAmount = Number(amount);
  const amountIsValid = parsePositive(amount) !== undefined;
  const parsedLimitPrice = Number(limitPrice);
  const limitPriceIsValid = parsePositive(limitPrice) !== undefined;
  const sideZone = limitZones?.find((zone) => zone.side === side);
  const activeQuote = quoteMatchesTicket(quote, quoteIntent, { assetId: stock.assetId, side, amount: parsedAmount })
    ? quote
    : undefined;
  const estimatedReceive = estimateReceive({ quote: activeQuote, priceUsd: stock.priceUsd, side, amount });
  const problem = ticketProblem({ tradableRoutes, side, amount, cashBalance, stockBalance });
  const blockingError = problem ? t(problem) : undefined;
  const liveRouteUnavailable = isNoRouteError(executionError);
  const status = quoteStatus({ hasQuote: Boolean(activeQuote), isLoading, liveRouteUnavailable });

  useEffect(() => {
    resetTrade();
    resetFeedback();
    resetLimitFeedback();
    return resetTrade;
  }, [resetFeedback, resetLimitFeedback, resetTrade]);

  const requestQuote = async ({ openReview }: { openReview: boolean }) => {
    setLocalError(undefined);

    if (!connected || !wallet) {
      if (openReview) {
        if (authenticated) setLocalError(walletError || t("ticket.walletPreparing"));
        else openSignIn();
      }
      return;
    }

    if (blockingError) {
      setLocalError(blockingError);
      return;
    }

    setFlowStatus("idle");
    await quoteTrade({
      wallet,
      assetId: stock.assetId,
      ticker: stock.ticker,
      side,
      amountUsd: side === "buy" ? parsedAmount : undefined,
      amount: side === "sell" ? parsedAmount : undefined,
      slippageBps: MARKET_QUOTE_SLIPPAGE_BPS,
    });

    const nextQuote = useExecutionStore.getState().quote;
    const nextError = useExecutionStore.getState().error;
    if (nextQuote) {
      setFlowStatus("quoted");
      if (openReview) setReviewOpen(true);
    } else if (nextError) {
      setFlowStatus("failed");
      setLocalError(nextError);
    }
  };

  const autoQuoteReady = orderMode === "market" && connected && wallet && !blockingError && !isLoading && !isRefreshingQuote;
  const autoQuote = useAutoQuote({
    quoteKey: autoQuoteReady ? `${wallet}:${stock.assetId}:${side}:${parsedAmount}` : undefined,
    activeQuote,
    onQuote: () => void requestQuote({ openReview: false }),
  });

  const changeMode = (nextMode: OrderMode) => {
    setOrderMode(nextMode);
    setReviewOpen(false);
    setLimitReviewOpen(false);
    setLimitProposal(undefined);
    setLocalError(undefined);
    resetLimitFeedback();
    if (nextMode === "market") autoQuote.forget();
  };

  const changeSide = (nextSide: TradeSide) => {
    setSide(nextSide);
    autoQuote.forget();
    resetTrade();
    setFlowStatus("idle");
    setLocalError(undefined);
    setReviewOpen(false);
    setLimitProposal(undefined);
    setLimitReviewOpen(false);
    const zone = limitZones?.find((item) => item.side === nextSide);
    setLimitPrice(zone ? String(zone.preferredUsd) : "");
  };

  const changeAmount = (nextAmount: string) => {
    setAmount(nextAmount);
    autoQuote.forget();
    if (quote || prepared || confirmation) {
      resetTrade();
      setFlowStatus("idle");
      setLocalError(undefined);
    }
  };

  const proposeLimit = async () => {
    setLocalError(undefined);
    if (!connected || !wallet) {
      if (auth.authenticated) setLocalError(auth.error || t("ticket.walletPreparing"));
      else auth.open();
      return;
    }
    if (blockingError) {
      setLocalError(blockingError);
      return;
    }
    if (!limitPriceIsValid) {
      setLocalError(t("ticket.invalidLimit"));
      return;
    }

    setLimitBusy(true);
    try {
      const proposal = await proposeLimitOrder({
        wallet,
        assetId: stock.assetId,
        ticker: stock.ticker,
        side,
        amountUsd: side === "buy" ? parsedAmount : undefined,
        amount: side === "sell" ? parsedAmount : undefined,
        limitPriceUsd: parsedLimitPrice,
        basis: sideZone?.basis,
        slippageBps: LIMIT_ORDER_SLIPPAGE_BPS,
      });
      setLimitProposal(proposal);
      setLimitReviewOpen(true);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : t("ticket.limitFailed"));
    } finally {
      setLimitBusy(false);
    }
  };

  const cta = ticketCta({
    executionEnabled: financialExecutionEnabled,
    authReady: auth.ready,
    authConfigured: Boolean(auth.configured),
    authenticated: auth.authenticated,
    authHasError: Boolean(auth.error),
    connected,
    hasWallet: Boolean(wallet),
    orderMode,
    hasActiveQuote: Boolean(activeQuote),
    hasProblem: Boolean(blockingError),
    limitPriceIsValid,
    isLoading,
    isRefreshingQuote,
    limitBusy,
  });

  const runCta = () => {
    switch (cta.action) {
      case "createWallet": return void auth.createWallet();
      case "signIn": return auth.open();
      case "proposeLimit": return void proposeLimit();
      case "openReview": return setReviewOpen(true);
      case "requestQuote": return void requestQuote({ openReview: true });
    }
  };

  const limitReceive = orderMode === "limit" ? limitEstimate({ side, amount, limitPrice }) : undefined;
  const buyDigits = side === "buy" ? 4 : 2;
  const formattedOutput = side === "buy"
    ? `${formatNumber(estimatedReceive, locale, 6)} ${stock.ticker}`
    : formatCurrency(estimatedReceive, locale);

  const routeValue = status === "quoted" && activeQuote
    ? formatQuotedRoute(activeQuote.provider, activeQuote.variant.symbol)
    : status === "fetching"
      ? t("ticket.fetchingQuote")
      : status === "noLiveRoute"
        ? t("ticket.noLiveRoute")
        : tradableRoutes
          ? t("ticket.catalogRoutes", { count: tradableRoutes })
          : t("ticket.noRouteShort");
  const minimumReceivedValue = activeQuote
    ? formatMinimumReceived(activeQuote, locale)
    : status === "fetching"
      ? t("ticket.fetchingQuote")
      : status === "noLiveRoute"
        ? t("ticket.unavailable")
        : t("ticket.waitingQuote");

  const input = side === "buy"
    ? { symbol: "USDC", name: "USD Coin", logoUrl: "/usdc.svg", tone: "cash" as const }
    : { symbol: stock.ticker, name: stock.name, logoUrl: stock.logoUrl, tone: "stock" as const };
  const output = side === "buy"
    ? { symbol: stock.ticker, name: stock.name, logoUrl: stock.logoUrl, tone: "stock" as const }
    : { symbol: "USDC", name: "USD Coin", logoUrl: "/usdc.svg", tone: "cash" as const };

  const errorShown = blockingError || executionError || limitError
    ? liveRouteUnavailable && orderMode === "market"
      ? t("ticket.noLiveRouteDetail", { ticker: stock.ticker })
      : (limitError ?? executionError ?? blockingError)
    : undefined;

  return {
    stock,
    limitZones,
    side,
    orderMode,
    amount,
    limitPrice,
    activeQuote,
    limitProposal,
    openOrders,
    errorShown,
    cta,
    runCta,
    changeMode,
    changeSide,
    changeAmount,
    setLimitPrice,
    amounts: {
      input: {
        ...input,
        label: side === "buy" ? t("ticket.pay") : t("ticket.sell"),
        balance: side === "buy"
          ? typeof cashBalance === "number"
            ? formatCurrency(cashBalance, locale)
            : auth.authenticated ? t("ticket.loadingBalance") : t("ticket.signInToLoad")
          : `${formatNumber(stockBalance, locale, 6)} ${stock.ticker}`,
        maxDisabled: !financialExecutionEnabled || side !== "sell" || stockBalance <= 0,
        fillMax: () => changeAmount(String(stockBalance)),
      },
      output: {
        ...output,
        label: side === "buy" ? t("ticket.buy") : t("ticket.receive"),
        estimate: activeQuote ? `${formatNumber(activeQuote.outputAmount, locale, 6)} ${activeQuote.outputSymbol}` : formattedOutput,
        value: orderMode === "limit"
          ? limitReceive !== undefined ? formatNumber(limitReceive, locale, buyDigits) : "0"
          : activeQuote
            ? formatNumber(activeQuote.outputAmount, locale, 4)
            : amountIsValid ? formatNumber(estimatedReceive, locale, buyDigits) : "0",
      },
    },
    summary: orderMode === "market"
      ? [
        { label: t("ticket.route"), value: routeValue },
        { label: t("ticket.minimumReceived"), value: minimumReceivedValue },
        { label: t("ticket.rate"), value: activeQuote ? `1 ${activeQuote.outputSymbol} ~ ${formatCurrency(activeQuote.estimatedPriceUsd, locale)}` : stock.priceUsd ? formatCurrency(stock.priceUsd, locale) : t("ticket.unavailable") },
        { label: t("ticket.networkFee"), value: activeQuote?.networkFeeUsd ? formatCurrency(activeQuote.networkFeeUsd, locale, 4) : t("ticket.estimatedByWallet") },
      ]
      : [
        { label: t("ticket.orderType"), value: t("ticket.triggerLimit") },
        { label: t("ticket.limitPrice"), value: limitPriceIsValid ? formatCurrency(parsedLimitPrice, locale) : t("ticket.enterPrice") },
        {
          label: t("ticket.ifFilled"),
          value: limitReceive !== undefined
            ? side === "buy"
              ? `${formatNumber(limitReceive, locale, 6)} ${stock.ticker}`
              : formatCurrency(limitReceive, locale)
            : "—",
        },
      ],
    marketSession: orderMode === "market" ? activeQuote?.marketSession : limitProposal?.marketSession,
    cancelDisabled: !financialExecutionEnabled || limit.flowStatus === "preparing" || limit.flowStatus === "signing",
    requestCancel: (orderKey: string) => {
      resetLimitFeedback();
      setCancelReviewKey(orderKey);
    },
    quoteReview: {
      open: reviewOpen,
      quote: activeQuote,
      status: flowStatus,
      confirmation,
      error: executionError,
      isRefreshingQuote,
      refreshFailed: refresh.refreshFailed,
      secondsLeft: refresh.secondsLeft,
      onRefreshQuote: () => void refresh.refreshQuote(),
      onClose: () => {
        setReviewOpen(false);
        if (flowStatus === "confirmed") {
          resetTrade();
          resetFeedback();
          autoQuote.forget();
        }
      },
      onSign: async (approvalId: string, reviewedQuote: QuoteResponse) => {
        await market.executeQuote(reviewedQuote, approvalId);
      },
      // PRICE_MOVED: the user chose the Jupiter alternative. Make it the active
      // quote (same intent, so refresh keeps working); the review modal then
      // prepares a fresh approval for it. Nothing is signed here.
      onAcceptAlternative: (alternative: QuoteResponse) => {
        seedQuote(alternative, useExecutionStore.getState().lastQuoteIntent);
        resetFeedback();
      },
    },
    limitReview: {
      open: limitReviewOpen,
      proposal: limitProposal,
      confirmation: limit.confirmation,
      error: limitError,
      status: limit.flowStatus === "idle" ? "quoted" as const : limit.flowStatus,
      onClose: () => setLimitReviewOpen(false),
      onSign: async (approvalId: string) => {
        if (!limitProposal) return;
        await limit.executeLimitOrder(limitProposal, approvalId);
      },
    },
    cancelReview: cancelReviewKey
      ? {
        orderKey: cancelReviewKey,
        status: limit.flowStatus,
        error: limitError,
        onClose: () => setCancelReviewKey(undefined),
        onConfirm: (approvalId: string) => limit.cancelLimitOrder(cancelReviewKey, approvalId),
      }
      : undefined,
  };
}

export type TradeTicketModel = ReturnType<typeof useTradeTicket>;
