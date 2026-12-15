import Link from 'next/link';
import { ArrowUpRight as ArrowUpRightIcon, ChartLine as ChartLineIcon } from 'lucide-react';
import { formatCurrency } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const tradingCalendarArtifact: ArtifactEntry<'trading_calendar'> = {
  Card: function TradingCalendarCard({ artifact }) {
    const { locale, t } = useI18n();
    return (
      <ArtifactShell icon={ChartLineIcon} label={t('artifacts.tradingCalendar')} tone="yellow">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted">{artifact.data.range.month ?? t('artifacts.rangeTo', { start: artifact.data.range.start ?? '', end: artifact.data.range.end ?? '' })}</p>
            <p className="font-display text-xl font-semibold">
              {formatCurrency(artifact.data.days.reduce((sum, day) => sum + day.pnlUsd, 0), locale)}
            </p>
          </div>
          <span className="rounded-full bg-panel/75 px-2 py-1 text-xs font-semibold">
            {t('artifacts.dayCount', { count: artifact.data.days.filter((day) => day.hasData).length })}
          </span>
        </div>
        <Link className="mt-4 inline-flex items-center gap-1 text-xs font-semibold" href="/app/calendar">
          {t('artifacts.openCalendar')} <ArrowUpRightIcon size={13} strokeWidth={1.5} />
        </Link>
      </ArtifactShell>
    );
  },
  chipLabel: (_artifact, _locale, t) => t('artifacts.tradingCalendar'),
};
