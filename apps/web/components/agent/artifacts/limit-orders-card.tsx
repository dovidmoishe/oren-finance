import { Clock as ClockIcon } from 'lucide-react';
import { formatCurrency } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const limitOrdersArtifact: ArtifactEntry<'limit_orders'> = {
  Card: function LimitOrdersCard({ artifact }) {
    const { locale, t } = useI18n();
    return (
      <ArtifactShell icon={ClockIcon} label={t('artifacts.limitOrders')} tone="plain">
        {artifact.data.length === 0 ? (
          <p className="text-xs text-muted">{t('artifacts.noLimitOrders')}</p>
        ) : (
          <div className="space-y-2">
            {artifact.data.slice(0, 5).map((order) => (
              <div
                className="flex items-center justify-between rounded-[14px] bg-panel/70 px-3 py-2 text-xs"
                key={order.orderKey}
              >
                <span>
                  {t(order.side === 'buy' ? 'artifacts.orderBuy' : 'artifacts.orderSell', { ticker: order.ticker ?? '—', price: formatCurrency(order.limitPriceUsd, locale) })}
                </span>
                <span className="font-mono capitalize text-muted">{order.status}</span>
              </div>
            ))}
          </div>
        )}
      </ArtifactShell>
    );
  },
  chipLabel: (artifact, _locale, t) => t('artifacts.chipLimitOrders', { count: artifact.data.length }),
};
