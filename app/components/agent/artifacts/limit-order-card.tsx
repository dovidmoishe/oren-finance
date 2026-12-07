import { ArrowLeftRight as ArrowLeftRightIcon } from 'lucide-react';
import { Button, formatCurrency, formatNumber } from '@/components/ui';
import { MarketSessionNotice } from '@/components/trading/market-session-notice';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const limitOrderArtifact: ArtifactEntry<'limit_order'> = {
  Card: function LimitOrderCard({ artifact, onReviewLimitOrder }) {
    const { locale, t } = useI18n();
    return (
      <ArtifactShell icon={ArrowLeftRightIcon} label={t('artifacts.limitProposal')} tone="lavender">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-muted">
              {artifact.data.side === 'buy' ? t('artifacts.buyLimit') : t('artifacts.sellLimit')}
            </p>
            <p className="font-display text-xl font-semibold">{artifact.data.ticker}</p>
          </div>
          <p className="font-mono text-sm font-semibold">
            {formatCurrency(artifact.data.limitPriceUsd, locale)}
          </p>
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-foreground/8 pt-3 text-xs">
          <span className="text-muted">{t('artifacts.notional')}</span>
          <span className="font-mono">{formatCurrency(artifact.data.amountUsd, locale)}</span>
        </div>
        <div className="mt-2 flex items-center justify-between text-xs">
          <span className="text-muted">{t('artifacts.ifFilled')}</span>
          <span className="font-mono">
            {formatNumber(artifact.data.takingAmount, locale, 6)} {artifact.data.outputSymbol}
          </span>
        </div>
        <MarketSessionNotice session={artifact.data.marketSession} variant="note" />
        {artifact.data.wouldFillImmediately ? (
          <p className="mt-3 rounded-[13px] bg-panel/60 px-3 py-2 text-[11px] leading-4 text-muted">
            {t('artifacts.throughMarket')}
          </p>
        ) : null}
        <Button
          className="mt-4 w-full"
          onClick={() => onReviewLimitOrder(artifact.data)}
          variant="primary"
        >
          {t('artifacts.reviewLimit')}
        </Button>
      </ArtifactShell>
    );
  },
  chipLabel: (artifact, _locale, t) => t(artifact.data.side === 'buy' ? 'artifacts.chipBuyLimit' : 'artifacts.chipSellLimit', { ticker: artifact.data.ticker }),
};
