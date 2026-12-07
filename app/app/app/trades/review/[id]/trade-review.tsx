'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useOrenAuth } from '@/components/auth/auth-context';
import { Button, formatCurrency, formatDateTime, formatNumber } from '@/components/ui';
import { QuoteReviewModal } from '@/components/trading/quote-review-modal';
import { useQuoteExecution } from '@/hooks/use-quote-execution';
import { MessageKeyError, shownFromUnknown, useI18n, useShownMessage, type ShownMessage } from '@/i18n/i18n';
import { USDC_MINT } from '@/lib/constants';
import { queryKeys } from '@/lib/query/keys';
import { quoteMatchesAgentIntent } from '@/lib/quote-matching';
import { getExecutionQuote } from '@/services/execution-service';
import { mcpApiOrigin } from '@/services/mcp-api-origin';
import { approveAgentTradeIntent, getAgentTradeIntent } from '@/services/mcp-service';
import type { QuoteResponse } from '@/types';

function isExpired(expiresAt: string) {
  return new Date(expiresAt).getTime() <= Date.now();
}

export function BrowserTradeReview({ intentId }: { intentId: string }) {
  const { authenticated, address, getAccessToken, open } = useOrenAuth();
  const { locale, timeZone, t } = useI18n();
  const [quote, setQuote] = useState<QuoteResponse>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ShownMessage>();
  const execution = useQuoteExecution();
  const apiOrigin = mcpApiOrigin();

  const intentQuery = useQuery({
    queryKey: queryKeys.mcp.intent(intentId),
    queryFn: async ({ signal }) => {
      const token = await getAccessToken();
      if (!token) throw new MessageKeyError('tradeReview.signInToReview');
      const intent = await getAgentTradeIntent(token, intentId, signal).catch(() => {
        throw new MessageKeyError('tradeReview.unavailable');
      });
      // The request must be this one, for the signed-in wallet, and still live.
      if (intent.id !== intentId || intent.wallet !== address || isExpired(intent.expiresAt))
        throw new MessageKeyError('tradeReview.unavailable');
      return intent;
    },
    enabled: Boolean(authenticated && address && apiOrigin),
    staleTime: Infinity,
  });
  const intent = intentQuery.data;
  const shownError = useShownMessage(
    error ?? (intentQuery.error ? shownFromUnknown(intentQuery.error, 'tradeReview.loadFailed') : undefined),
  );

  async function loadQuote() {
    if (!intent || !address || loading) return;
    setLoading(true);
    setError(undefined);
    setQuote(undefined);
    execution.resetFeedback();
    try {
      if (isExpired(intent.expiresAt)) throw new MessageKeyError('tradeReview.expired');
      const result = await getExecutionQuote({
        side: intent.side,
        assetId: intent.assetId,
        ticker: intent.ticker,
        amountUsd: intent.amountUsd,
        amount: intent.amountShares,
        preferredMint: intent.stockMint,
        slippageBps: intent.slippageBps,
        wallet: address,
      });
      if (!quoteMatchesAgentIntent(result, intent, USDC_MINT)) throw new MessageKeyError('tradeReview.mismatch');
      setQuote(result);
    } catch (cause) {
      setError(shownFromUnknown(cause, 'tradeReview.quoteFailed'));
    } finally {
      setLoading(false);
    }
  }

  async function signReviewedQuote(approvalId: string, reviewedQuote: QuoteResponse) {
    if (!apiOrigin || !intent) return;
    try {
      const token = await getAccessToken();
      if (!token) throw new MessageKeyError('tradeReview.signInToApprove');
      await approveAgentTradeIntent(token, intent.id, approvalId).catch(() => {
        throw new MessageKeyError('tradeReview.approvalMismatch');
      });
      await execution.executeQuote(reviewedQuote, approvalId);
    } catch (cause) {
      setError(shownFromUnknown(cause, 'tradeReview.approveFailed'));
    }
  }

  const title = intent?.side === 'buy' ? 'tradeReview.titleBuy' : intent?.side === 'sell' ? 'tradeReview.titleSell' : 'tradeReview.titleTrade';
  return <section className="mx-auto max-w-xl px-5 py-12">
    <h1 className="text-3xl font-semibold">{t(title)}</h1>
    <p className="mt-3 text-muted">{t('tradeReview.intro')}</p>
    {!authenticated && <Button className="mt-6" onClick={open} size="xl" variant="primary">{t('tradeReview.signIn')}</Button>}
    {intent && <div className="mt-6 rounded-2xl border border-border bg-panel p-5">
      <p>{t('tradeReview.stock', { stock: intent.assetId })}</p>
      <p>{intent.side === 'buy'
        ? t('tradeReview.spend', { amount: formatCurrency(intent.amountUsd, locale) })
        : t('tradeReview.sell', { shares: formatNumber(intent.amountShares, locale, 9) })}</p>
      <p>{t('tradeReview.maxSlippage', { percent: `${formatNumber(intent.slippageBps / 100, locale, 2)}%` })}</p>
      <p className="mt-3 text-sm text-muted">{t('tradeReview.expires', { time: formatDateTime(intent.expiresAt, locale, timeZone, t('common.unknown')) })}</p>
    </div>}
    {shownError && <p className="mt-5 text-sm text-error" role="alert">{shownError}</p>}
    {intent && <Button className="mt-6" disabled={loading} onClick={() => void loadQuote()} size="xl" variant="primary">{loading ? t('tradeReview.gettingQuote') : quote ? t('tradeReview.refreshQuote') : t('tradeReview.getQuote')}</Button>}
    <QuoteReviewModal
      open={Boolean(quote)}
      quote={quote}
      status={execution.flowStatus}
      confirmation={execution.confirmation}
      error={execution.error ?? shownError}
      onClose={() => setQuote(undefined)}
      onSign={signReviewedQuote}
    />
  </section>;
}
