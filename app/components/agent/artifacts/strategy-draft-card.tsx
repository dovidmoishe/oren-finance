'use client';

import { Loader2 as LoaderIcon, ScrollText as ScrollTextIcon, TriangleAlert as AlertIcon } from 'lucide-react';
import { useOrenAuth } from '@/components/auth/auth-context';
import { useWallet } from '@/components/auth/wallet-context';
import { Button } from '@/components/ui';
import { useDiscardStrategyDraft, useStrategyDraftQuery } from '@/hooks/queries/strategy-drafts';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/keys';
import type { StrategyDraftView } from '@/lib/strategy-drafts';
import { useAgentStore } from '@/store';
import type { StrategyDraftArtifact } from '@/types';
import { ArtifactShell } from './artifact-shell';
import { StrategyDraftResult } from './strategy-draft-result';
import type { ArtifactEntry } from './types';

const STEP_LABEL: Record<string, MessageKey> = {
  queued: 'artifacts.strategyDraft.step.queued',
  writing: 'artifacts.strategyDraft.step.writing',
  testing: 'artifacts.strategyDraft.step.testing',
  fixing: 'artifacts.strategyDraft.step.fixing',
  saving: 'artifacts.strategyDraft.step.saving',
  done: 'artifacts.strategyDraft.step.done',
};

/** Sends a follow-up to the agent as the user, the same as typing it. */
function useSendToAgent() {
  const { publicKey } = useWallet();
  const sendMessage = useAgentStore((state) => state.sendMessage);
  const isSending = useAgentStore((state) => state.isSending);
  const wallet = publicKey?.toBase58();
  return {
    disabled: !wallet || isSending,
    send: (message: string) => {
      if (wallet) void sendMessage(message, wallet);
    },
  };
}

function StrategyDraftCard({ data }: { data: StrategyDraftArtifact }) {
  const { t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const query = useStrategyDraftQuery(userId, data.draftId, auth.getAccessToken);
  const discard = useDiscardStrategyDraft(userId, data.draftId, auth.getAccessToken);
  const agent = useSendToAgent();
  const view = query.data;

  return (
    <ArtifactShell icon={ScrollTextIcon} label={t('artifacts.strategyDraft.label')} tone="plain">
      {!userId ? (
        <p className="text-sm text-muted">{t('artifacts.strategyDraft.signIn')}</p>
      ) : !view ? (
        query.isError ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <p className="text-muted">{t('artifacts.strategyDraft.loadFailed')}</p>
            <Button onClick={() => void query.refetch()} size="sm">{t('common.retry')}</Button>
          </div>
        ) : (
          <Drafting thesis={data.thesis} view={null} />
        )
      ) : view.discarded ? (
        <p className="text-sm text-muted">{t('artifacts.strategyDraft.discarded')}</p>
      ) : view.status === 'drafting' ? (
        <Drafting thesis={view.thesis} view={view} />
      ) : view.status === 'gated' && view.result && view.versionId ? (
        <StrategyDraftResult
          canChange={!agent.disabled}
          discardError={discard.isError}
          discarding={discard.isPending}
          onChange={() =>
            agent.send(t('artifacts.strategyDraft.changePrompt', { name: view.result!.card.name, versionId: view.versionId! }))
          }
          onDiscard={() => discard.mutate()}
          view={{ ...view, result: view.result, versionId: view.versionId }}
        />
      ) : (
        <Ended
          canSend={!agent.disabled}
          discarding={discard.isPending}
          onDiscard={() => discard.mutate()}
          onReshape={() => agent.send(t('artifacts.strategyDraft.reshapePrompt', { thesis: view.thesis }))}
          view={view}
        />
      )}
    </ArtifactShell>
  );
}

function Drafting({ thesis, view }: { thesis: string; view: StrategyDraftView | null }) {
  const { t } = useI18n();
  const progress = view?.progress;
  const step = STEP_LABEL[progress?.step ?? 'queued'] ?? STEP_LABEL.queued;
  return (
    <div className="space-y-3" aria-busy="true">
      <p className="flex items-center gap-2 text-sm font-medium" role="status">
        <LoaderIcon aria-hidden className="size-4 shrink-0 animate-spin text-muted motion-reduce:animate-none" />
        <span>
          {t('artifacts.strategyDraft.drafting')} · {t(step, { draft: Math.max(1, progress?.draft ?? 1) })}
        </span>
      </p>
      <Thesis thesis={thesis} />
      <p className="text-xs text-muted">{t('artifacts.strategyDraft.timing')}</p>
    </div>
  );
}

function Thesis({ thesis }: { thesis: string }) {
  const { t } = useI18n();
  return (
    <blockquote className="rounded-[13px] bg-panel-subtle px-3 py-2 text-sm">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{t('artifacts.strategyDraft.yourIdea')}</p>
      <p className="mt-1 [overflow-wrap:anywhere]">{thesis}</p>
    </blockquote>
  );
}

function Ended({ view, canSend, discarding, onReshape, onDiscard }: {
  view: StrategyDraftView;
  canSend: boolean;
  discarding: boolean;
  onReshape: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const declined = view.status === 'declined';
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <AlertIcon aria-hidden className="size-4 shrink-0 text-warning" />
        {t(declined ? 'artifacts.strategyDraft.declined' : 'artifacts.strategyDraft.failed')}
      </p>
      {view.reason ? <p className="text-sm">{view.reason}</p> : null}
      <p className="text-sm text-muted">
        {t(declined ? 'artifacts.strategyDraft.declinedInstead' : 'artifacts.strategyDraft.failedInstead')}
      </p>
      <Thesis thesis={view.thesis} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={!canSend} onClick={onReshape} size="sm" variant="primary">
          {t('artifacts.strategyDraft.tryAnother')}
        </Button>
        <Button disabled={discarding} onClick={onDiscard} size="sm" variant="ghost">
          {t('artifacts.strategyDraft.discard')}
        </Button>
      </div>
    </div>
  );
}

export const strategyDraftArtifact: ArtifactEntry<'strategy_draft'> = {
  Card: function StrategyDraftArtifactCard({ artifact }) {
    return <StrategyDraftCard data={artifact.data} />;
  },
  chipLabel: (_artifact, _locale, t) => t('artifacts.strategyDraft.chip'),
};
