import { useEffect } from 'react';
import { ArrowLeftRight as ArrowLeftRightIcon, Clock as ClockIcon } from 'lucide-react';
import { InterfaceIcon } from '@/components/ui/interface-icon';
import { Button, formatCurrency, formatNumber, formatPercent } from '@/components/ui';
import { MarketSessionNotice } from '@/components/trading/market-session-notice';
import { useQuoteRefresh } from '@/hooks/use-quote-refresh';
import { useI18n } from '@/i18n/i18n';
import { useExecutionStore } from '@/store';
import type { QuoteResponse } from '@/types';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

function QuoteArtifact({
  quote,
  onReview,
}: {
  quote: QuoteResponse;
  onReview: (quote: QuoteResponse) => void;
}) {
  const { locale, t } = useI18n();
  const seedQuote = useExecutionStore((state) => state.seedQuote);
  const storeQuote = useExecutionStore((state) => state.quote);
  const {
    secondsLeft,
    expired,
    isRefreshingQuote,
    refreshFailed,
    refreshQuote,
  } = useQuoteRefresh({
    enabled: true,
    seedQuote: quote,
  });

  useEffect(() => {
    seedQuote(quote);
  }, [quote, seedQuote]);

  const liveQuote =
    storeQuote?.id === quote.id ||
    (storeQuote?.assetId === quote.assetId &&
      storeQuote?.side === quote.side &&
      storeQuote?.amountUsd === quote.amountUsd)
      ? storeQuote
      : quote;

  return (
    <ArtifactShell icon={ArrowLeftRightIcon} label={t('artifacts.executableQuote')} tone="yellow">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.12em] text-muted">{liveQuote.side === 'buy' ? t('artifacts.buy') : t('artifacts.sell')}</p>
          <p className="font-display text-xl font-semibold">{liveQuote.ticker}</p>
        </div>
        <p className="font-mono text-sm font-semibold">{formatCurrency(liveQuote.amountUsd, locale)}</p>
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-foreground/8 pt-3 text-xs">
        <span className="text-muted">{t('artifacts.estimatedReceive')}</span>
        <span className="font-mono">{formatNumber(liveQuote.outputAmount, locale, 6)} {liveQuote.outputSymbol}</span>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-muted">{t('artifacts.priceImpact')}</span>
        <span className="font-mono">{formatPercent(liveQuote.priceImpactPercent, locale, false)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-muted">{t('artifacts.quoteExpiry')}</span>
        <span className="font-mono">
          {isRefreshingQuote
            ? t('artifacts.updating')
            : expired
              ? t('artifacts.refreshing')
              : t('artifacts.secondsLeft', { seconds: secondsLeft })}
        </span>
      </div>
      <MarketSessionNotice session={liveQuote.marketSession} variant="note" />
      <p className="mt-3 rounded-[13px] bg-panel/60 px-3 py-2 text-[11px] leading-4 text-muted">
        {refreshFailed
          ? t('artifacts.refreshFailed')
          : isRefreshingQuote || expired
            ? t('artifacts.updatingRoute')
            : t('artifacts.liveQuoteNote')}
      </p>
      {refreshFailed ? (
        <Button
          className="mt-4 w-full"
          onClick={() => void refreshQuote()}
          variant="secondary"
        >
          <ClockIcon size={15} strokeWidth={1.5} />
          {t('artifacts.retryRefresh')}
        </Button>
      ) : (
        <Button
          className="mt-4 w-full"
          disabled={isRefreshingQuote || expired}
          onClick={() => onReview(liveQuote)}
          variant="primary"
        >
          <InterfaceIcon
            icon={isRefreshingQuote || expired ? ClockIcon : ArrowLeftRightIcon}
            size={15}
            strokeWidth={1.5}
          />
          {isRefreshingQuote || expired ? t('artifacts.updatingQuote') : t('artifacts.reviewQuote')}
        </Button>
      )}
    </ArtifactShell>
  );
}

export const quoteArtifact: ArtifactEntry<'quote'> = {
  // Keyed by quote id so a new quote restarts its refresh timer.
  Card: ({ artifact, onReviewQuote }) => <QuoteArtifact key={artifact.data.id} onReview={onReviewQuote} quote={artifact.data} />,
  chipLabel: (artifact, _locale, t) => t(artifact.data.side === 'buy' ? 'artifacts.chipBuy' : 'artifacts.chipSell', { ticker: artifact.data.ticker }),
};
