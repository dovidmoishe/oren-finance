import Link from 'next/link';
import { formatRatioPercent } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import type { ArtifactEntry } from './types';

export const researchArtifact: ArtifactEntry<'research'> = {
  Card: function ResearchCard({ artifact, onNavigate }) {
    const { locale, t } = useI18n();
    const report = artifact.data;
    return <div className="rounded-2xl border border-border bg-panel p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('artifacts.research')}</p>
      <h3 className="mt-1 font-display text-base font-semibold">{report.name} · {report.ticker}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{report.analysis.data?.summary ?? t('artifacts.analysisUnavailable')}</p>
      <p className="mt-2 text-xs text-muted">{report.opinions.data ? t('artifacts.writers', { count: report.opinions.data.distinctAuthors, coverage: report.opinions.data.coverage }) : t('artifacts.writersUnavailable')}{report.portfolio.data ? ` · ${t('artifacts.portfolioShare', { percent: formatRatioPercent(report.portfolio.data.allocationPercent / 100, locale, 1) })}` : ''}</p>
      <Link className="mt-3 inline-block text-sm font-medium underline-offset-2 hover:underline" href={`/app/stocks/${encodeURIComponent(report.assetId)}`} onClick={onNavigate}>{t('artifacts.openResearch')}</Link>
    </div>;
  },
  chipLabel: (artifact, _locale, t) => t('artifacts.chipResearch', { ticker: artifact.data.ticker }),
};
