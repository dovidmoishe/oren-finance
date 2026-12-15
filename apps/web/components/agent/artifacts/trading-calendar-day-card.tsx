import { Activity as ActivityIcon } from 'lucide-react';
import { cn, formatCurrency, formatSignedPercent } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const tradingCalendarDayArtifact: ArtifactEntry<'trading_calendar_day'> = {
  Card: function TradingCalendarDayCard({ artifact }) {
    const { locale, t } = useI18n();
    return (
      <ArtifactShell icon={ActivityIcon} label={t('artifacts.calendarDay')} tone="plain">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted">{artifact.data.date}</p>
            <p className="font-display text-xl font-semibold">{formatCurrency(artifact.data.summary.pnlUsd, locale)}</p>
          </div>
          <span className={cn('rounded-full px-2 py-1 text-xs font-semibold', artifact.data.summary.pnlUsd >= 0 ? 'bg-accent-yellow' : 'bg-accent-pink')}>
            {formatSignedPercent(artifact.data.summary.returnPct, locale)}
          </span>
        </div>
        {artifact.data.contributors.length ? (
          <div className="mt-3 space-y-2 border-t border-foreground/8 pt-3">
            {artifact.data.contributors.slice(0, 3).map((item) => (
              <div className="flex items-center justify-between text-xs" key={item.assetId}>
                <span className="font-semibold">{item.ticker}</span>
                <span className="font-mono">{formatCurrency(item.valueChangeUsd, locale)}</span>
              </div>
            ))}
          </div>
        ) : null}
      </ArtifactShell>
    );
  },
  chipLabel: (artifact) => artifact.data.date,
};
