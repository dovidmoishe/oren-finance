import Link from 'next/link';
import { ArrowUpRight as ArrowUpRightIcon, ChartLine as ChartLineIcon } from 'lucide-react';
import { cn, formatCurrency, formatSignedPercent } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const stockArtifact: ArtifactEntry<'stock'> = {
  Card: function StockCard({ artifact, onNavigate }) {
    const { locale, t } = useI18n();
    const stock = artifact.data;
    return (
      <ArtifactShell icon={ChartLineIcon} label={t('artifacts.stockSnapshot')} tone="plain">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="font-display text-xl font-semibold">{stock.ticker}</p>
            <p className="text-xs text-muted">{stock.name}</p>
          </div>
          <div className="text-right">
            <p className="font-mono font-semibold">
              {formatCurrency(stock.priceUsd, locale)}
            </p>
            <p className={cn('text-xs', (stock.change24hPct ?? 0) >= 0 ? 'text-positive' : 'text-negative')}>
              {stock.change24hPct === undefined
                ? t('artifacts.noDailyChange')
                : formatSignedPercent(stock.change24hPct, locale)}
            </p>
          </div>
        </div>
        <Link
          className="mt-4 inline-flex items-center gap-1 text-xs font-semibold"
          href={`/app/stocks/${stock.assetId}`}
          onClick={onNavigate}
        >
          {t('artifacts.openStock')} <ArrowUpRightIcon size={13} strokeWidth={1.5} />
        </Link>
      </ArtifactShell>
    );
  },
  chipLabel: (artifact) => artifact.data.ticker,
};
