import { Activity as ActivityIcon } from 'lucide-react';
import { cn, formatCurrency, formatDateTime, formatNumber, formatSignedPercent } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell, Metric } from './artifact-shell';
import { formatBitgetSymbol, formatSession } from './format';
import type { ArtifactEntry } from './types';

export const bitgetMarketArtifact: ArtifactEntry<'bitget_market'> = {
  Card: function BitgetMarketCard({ artifact }) {
    const { locale, timeZone, t } = useI18n();
    const context = artifact.data;
    const quote = context.quote;
    const change = quote?.change24hPct;
    const observedAt = formatDateTime(context.source.observedAt, locale, timeZone, '');
    return (
      <ArtifactShell icon={ActivityIcon} label={t('artifacts.bitget')} tone="plain">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-xl font-semibold">
              {context.symbol ? formatBitgetSymbol(context.symbol) : context.ticker}
            </p>
            <p className="mt-1 text-xs text-muted">
              {context.available
                ? t('artifacts.bitgetLive', { range: context.range })
                : context.reason === 'BITGET_REALITY_SYMBOL_UNAVAILABLE'
                  ? t('artifacts.bitgetNoMarket')
                  : t('artifacts.bitgetUnavailable')}
            </p>
          </div>
          {quote ? (
            <div className="text-right">
              <p className="font-mono font-semibold">{formatCurrency(quote.lastPriceUsd, locale)}</p>
              <p className={cn('text-xs', (change ?? 0) >= 0 ? 'text-positive' : 'text-negative')}>
                {change === undefined ? t('artifacts.change24hMissing') : formatSignedPercent(change, locale)}
              </p>
            </div>
          ) : null}
        </div>
        {quote ? (
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <Metric
              label={t('artifacts.turnover24h')}
              value={formatCurrency(quote.turnover24hUsd, locale)}
            />
            <Metric
              label={t('artifacts.spread')}
              value={quote.spreadBps === undefined ? formatNumber(undefined, locale) : t('artifacts.bps', { value: formatNumber(quote.spreadBps, locale, 1) })}
            />
          </div>
        ) : null}
        {context.comparison ? (
          <div className="mt-2 flex items-center justify-between rounded-[14px] bg-panel-subtle px-3 py-2 text-xs">
            <span className="text-muted">{t('artifacts.vsReference')}</span>
            <span className="font-mono font-semibold">
              {formatSignedPercent(context.comparison.differencePct, locale)}
            </span>
          </div>
        ) : null}
        {context.trading ? (
          <p className="mt-3 text-[11px] leading-4 text-muted">
            {context.trading.weekendTradable ? t('artifacts.weekendTradable') : t('artifacts.standardSessions')}
            {context.trading.supportedPeriods.length
              ? ` · ${context.trading.supportedPeriods.map(formatSession).join(', ')}`
              : ''}
          </p>
        ) : null}
        <p className="mt-2 text-[10px] text-muted-2">
          {context.source.stale ? t('artifacts.bitgetCached', { time: observedAt }) : t('artifacts.bitgetObserved', { time: observedAt })}
        </p>
        {context.warnings?.length ? (
          <p className="mt-2 rounded-[12px] bg-tone-yellow px-3 py-2 text-[10px] leading-4 text-muted">
            {context.warnings.join(' ')}
          </p>
        ) : null}
      </ArtifactShell>
    );
  },
  chipLabel: (artifact, _locale, t) => t('artifacts.chipBitget', {
    symbol: artifact.data.symbol ? formatBitgetSymbol(artifact.data.symbol) : artifact.data.ticker,
  }),
};
