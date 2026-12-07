import { BriefcaseBusiness as BriefcaseBusinessIcon } from 'lucide-react';
import { Button, formatCurrency, formatRatioPercent } from '@/components/ui';
import { MarketSessionNotice } from '@/components/trading/market-session-notice';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const copyPortfolioArtifact: ArtifactEntry<'copy_portfolio_proposal'> = {
  Card: function CopyPortfolioCard({ artifact, onReviewBasket }) {
    const { locale, t } = useI18n();
    return (
      <ArtifactShell icon={BriefcaseBusinessIcon} label={t('artifacts.copyPortfolio')} tone="lavender">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted">{t('artifacts.copying', { name: artifact.data.source.displayName })}</p>
            <p className="font-display text-xl font-semibold">{formatCurrency(artifact.data.amountUsd, locale)}</p>
          </div>
          <span className="rounded-full bg-panel/75 px-2 py-1 text-xs font-semibold">
            {t('artifacts.stockCount', { count: artifact.data.allocations.length })}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {artifact.data.allocations.map((allocation) => (
            <span className="rounded-full bg-panel/75 px-2 py-1 text-[11px] font-semibold" key={allocation.assetId}>
              {allocation.ticker} {formatRatioPercent(allocation.weightPercent / 100, locale, 0)}
            </span>
          ))}
        </div>
        <p className="mt-3 text-xs leading-5 text-muted">{artifact.data.riskCopy}</p>
        <MarketSessionNotice session={artifact.data.basket.marketSession} variant="note" />
        <Button className="mt-4 w-full" onClick={() => onReviewBasket(artifact.data.basket)} variant="primary">
          {t('artifacts.reviewCopy')}
        </Button>
      </ArtifactShell>
    );
  },
  chipLabel: (artifact, _locale, t) => t('artifacts.chipCopy', { name: artifact.data.source.displayName }),
};
