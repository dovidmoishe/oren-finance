'use client';

import { SlidersHorizontal as SlidersIcon } from 'lucide-react';
import { useState } from 'react';
import { useOrenAuth } from '@/components/auth/auth-context';
import { Button, ButtonLink } from '@/components/ui';
import { useChangeStrategyRun } from '@/hooks/queries/strategies';
import { agentHref } from '@/lib/agent-routes';
import { useI18n } from '@/i18n/i18n';
import type { StrategyRunProposal } from '@/types';
import { ArtifactShell } from './artifact-shell';
import type { ArtifactEntry } from './types';

/**
 * A params or limits change the agent proposed for a paper run. Nothing
 * changes until the user taps Apply, which calls the run's existing params
 * and limits routes.
 */
function StrategyRunProposalCard({ data }: { data: StrategyRunProposal }) {
  const { t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const change = useChangeStrategyRun(userId, data.runId, auth.getAccessToken);
  const [applied, setApplied] = useState(false);

  const apply = async () => {
    if (data.nextParams) await change.mutateAsync({ kind: 'params', params: data.nextParams });
    if (data.nextLimits) await change.mutateAsync({ kind: 'limits', limits: data.nextLimits });
    setApplied(true);
  };
  const changedLimits = data.limits
    ? data.limits.to.map((to, i) => ({ from: data.limits!.from[i], to })).filter((l) => l.from !== l.to)
    : [];

  return (
    <ArtifactShell icon={SlidersIcon} label={t('artifacts.runProposal.label')} tone="lavender">
      <div className="space-y-3 text-sm">
        <p className="font-display text-lg font-semibold">{data.name}</p>
        <p>{data.reason}</p>
        {data.params.length ? (
          <div>
            <p className="text-xs font-semibold text-muted">{t('artifacts.runProposal.settings')}</p>
            <ul className="mt-1 space-y-1">
              {data.params.map((p) => (
                <li className="flex flex-wrap justify-between gap-x-3" key={p.name}>
                  <span>{p.label}</span>
                  <span className="font-mono text-xs">
                    {t('artifacts.runProposal.change', { from: p.from === null ? '—' : String(p.from), to: String(p.to) })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {changedLimits.length ? (
          <div>
            <p className="text-xs font-semibold text-muted">{t('artifacts.runProposal.limits')}</p>
            <ul className="mt-1 space-y-1">
              {changedLimits.map((l) => (
                <li key={l.to}>
                  <span className="text-muted line-through">{l.from}</span>
                  <span className="block">{l.to}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {applied ? (
          <p className="font-medium" role="status">{t('artifacts.runProposal.applied')}</p>
        ) : (
          <p className="text-xs text-muted">{t('artifacts.runProposal.pending')}</p>
        )}
        {change.isError ? <p className="text-xs text-danger">{t('artifacts.runProposal.applyFailed')}</p> : null}
        <div className="flex flex-wrap gap-2">
          {!applied ? (
            <Button disabled={!userId || change.isPending} onClick={() => void apply().catch(() => undefined)} size="sm" variant="primary">
              {change.isPending ? t('artifacts.runProposal.applying') : t('artifacts.runProposal.apply')}
            </Button>
          ) : null}
          <ButtonLink href={agentHref(data.runId)} size="sm">
            {t('artifacts.runProposal.openRun')}
          </ButtonLink>
        </div>
      </div>
    </ArtifactShell>
  );
}

export const strategyRunProposalArtifact: ArtifactEntry<'strategy_run_proposal'> = {
  Card: function StrategyRunProposalArtifactCard({ artifact }) {
    return <StrategyRunProposalCard data={artifact.data} />;
  },
  chipLabel: (artifact, _locale, t) => t('artifacts.runProposal.chip', { name: artifact.data.name }),
};
