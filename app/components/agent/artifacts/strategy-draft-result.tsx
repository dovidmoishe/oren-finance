'use client';

import { ArrowRight as ArrowRightIcon, CircleCheck as CheckIcon } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { playbookHref } from '@/lib/agent-routes';
import { modelLabel, type StrategyDraftView } from '@/lib/strategy-drafts';

type GatedView = StrategyDraftView & { result: NonNullable<StrategyDraftView['result']>; versionId: string };

const SHOWN_ASSETS = 5;

/**
 * A draft that passed every gate, kept short in the chat: its name, what it
 * does and its assets. The backtest, settings, limits and changes from the
 * idea live on the strategy page the main button opens.
 */
export function StrategyDraftResult({ view, canChange, discarding, discardError, onChange, onDiscard }: {
  view: GatedView;
  canChange: boolean;
  discarding: boolean;
  discardError: boolean;
  onChange: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const { card } = view.result;
  const extra = card.assets.length - SHOWN_ASSETS;
  return (
    <div className="space-y-3 text-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-success">
        <CheckIcon aria-hidden className="size-3.5" />
        {t('artifacts.strategyDraft.ready')}
      </p>
      <div>
        <p className="font-display text-lg font-semibold">{card.name}</p>
        <p className="mt-1 line-clamp-3 text-muted">{card.summary}</p>
      </div>
      <ul aria-label={t('strategies.page.assets')} className="flex flex-wrap gap-1.5">
        {card.assets.slice(0, SHOWN_ASSETS).map((asset) => (
          <li className="rounded-full bg-panel-subtle px-2 py-0.5 text-xs font-medium" key={asset}>{asset}</li>
        ))}
        {extra > 0 ? <li className="px-1 py-0.5 text-xs text-muted">{t('artifacts.strategyDraft.moreAssets', { count: extra })}</li> : null}
      </ul>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <ButtonLink href={playbookHref(view.versionId)} size="sm" variant="primary">
          {t('artifacts.strategyDraft.open')}
          <ArrowRightIcon aria-hidden className="size-4" />
        </ButtonLink>
        <Button disabled={!canChange} onClick={onChange} size="sm">
          {t('artifacts.strategyDraft.change')}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-foreground/8 pt-2.5">
        <p className="text-xs text-muted">{t('artifacts.strategyDraft.writtenBy', { model: modelLabel(view.authorModel) })}</p>
        <Button disabled={discarding} onClick={onDiscard} size="sm" variant="ghost">
          {t('artifacts.strategyDraft.discard')}
        </Button>
      </div>
      {discardError ? <p className="text-xs text-danger">{t('artifacts.strategyDraft.discardFailed')}</p> : null}
    </div>
  );
}
