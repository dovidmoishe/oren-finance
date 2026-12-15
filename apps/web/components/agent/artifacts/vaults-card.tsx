import { Vault as VaultIcon } from 'lucide-react';
import { formatCurrency } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

export const vaultsArtifact: ArtifactEntry<'vaults'> = {
  Card: function VaultsCard({ artifact }) {
    const { locale, t } = useI18n();
    const nextUnlock = [...artifact.data.positions].sort(
      (a, b) => new Date(a.unlockAt).getTime() - new Date(b.unlockAt).getTime(),
    )[0];
    return (
      <ArtifactShell icon={VaultIcon} label={t('artifacts.vault')} tone="lavender">
        <p className="font-display text-2xl font-semibold">{formatCurrency(artifact.data.totalLockedValueUsd, locale)}</p>
        <p className="mt-1 text-xs text-muted">
          {t('artifacts.lockedPositions', { count: artifact.data.positions.length })}
          {nextUnlock ? ` · ${t('artifacts.nextUnlock', { ticker: nextUnlock.ticker ?? t('artifacts.asset') })}` : ''}
        </p>
        <p className="mt-2 text-xs leading-5 text-muted">
          {t('artifacts.vaultNotLive')}
        </p>
      </ArtifactShell>
    );
  },
  chipLabel: (_artifact, _locale, t) => t('artifacts.vaultPositions'),
};
