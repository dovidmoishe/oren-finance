import { BriefcaseBusiness as BriefcaseBusinessIcon } from 'lucide-react';
import { formatCurrency, formatRatioPercent } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell, Metric } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const portfolioArtifact: ArtifactEntry<'portfolio'> = {
  Card: function PortfolioCard({ artifact }) {
    const { locale, t } = useI18n();
    const portfolio = artifact.data;
    return (
      <ArtifactShell icon={BriefcaseBusinessIcon} label={t('artifacts.portfolio')} tone="pink">
        <p className="font-display text-2xl font-semibold">
          {formatCurrency(portfolio.totalValueUsd, locale)}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <Metric label={t('artifacts.available')} value={formatCurrency(portfolio.availableValueUsd, locale)} />
          <Metric label={t('artifacts.locked')} value={formatCurrency(portfolio.lockedValueUsd, locale)} />
        </div>
        {portfolio.positions.length ? (
          <div className="mt-3 space-y-2 border-t border-foreground/8 pt-3">
            {portfolio.positions.slice(0, 3).map((position) => (
              <div className="flex items-center justify-between text-xs" key={position.assetId}>
                <span className="font-semibold">{position.ticker}</span>
                <span className="font-mono">
                  {formatCurrency(position.valueUsd, locale)} ·{' '}
                  {formatRatioPercent(portfolio.totalValueUsd > 0 ? position.valueUsd / portfolio.totalValueUsd : 0, locale, 0)}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </ArtifactShell>
    );
  },
  chipLabel: (artifact, locale, t) => t('artifacts.chipPortfolio', { value: formatCurrency(artifact.data.totalValueUsd, locale) }),
};
