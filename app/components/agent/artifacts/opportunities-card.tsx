import Link from 'next/link';
import { ChartLine as ChartLineIcon } from 'lucide-react';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const opportunitiesArtifact: ArtifactEntry<'opportunities'> = {
  Card: function OpportunitiesCard({ artifact, onNavigate }) {
    const { t } = useI18n();
    return (
      <ArtifactShell icon={ChartLineIcon} label={t('artifacts.topOpportunities')} tone="yellow">
        <div className="space-y-2">
          {artifact.data.slice(0, 5).map((stock, index) => (
            <Link
              className="flex items-center justify-between rounded-[14px] bg-panel/70 px-3 py-2 text-xs hover:bg-panel"
              href={`/app/stocks/${stock.assetId}`}
              key={stock.assetId}
              onClick={onNavigate}
            >
              <span><span className="mr-2 text-muted">{index + 1}</span><strong>{stock.ticker}</strong></span>
              <span className="font-mono font-semibold">{Math.round(stock.opportunityScore ?? 0)}</span>
            </Link>
          ))}
        </div>
      </ArtifactShell>
    );
  },
  chipLabel: (artifact, _locale, t) => t('artifacts.chipOpportunities', { count: artifact.data.length }),
};
