import { Vault as VaultIcon } from 'lucide-react';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

type PreparedType = 'prepared_swap' | 'prepared_basket' | 'prepared_lock' | 'prepared_unlock';

function PreparedActionCard() {
  const { t } = useI18n();
  return (
    <ArtifactShell icon={VaultIcon} label={t('artifacts.preparedAction')} tone="plain">
      <p className="text-sm font-semibold">{t('artifacts.walletReview')}</p>
      <p className="mt-1 text-xs leading-5 text-muted">
        {t('artifacts.preparedNote')}
      </p>
    </ArtifactShell>
  );
}

/** Every prepared transaction shows the same "review in your wallet" card. */
export function preparedActionArtifact<K extends PreparedType>(): ArtifactEntry<K> {
  return {
    Card: PreparedActionCard,
    chipLabel: (_artifact, _locale, t) => t('artifacts.preparedAction'),
  };
}
