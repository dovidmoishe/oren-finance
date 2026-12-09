'use client';

import { ShieldCheck as ShieldIcon } from 'lucide-react';
import { Button, ButtonLink, formatCurrency } from '@/components/ui';
import { useI18n } from '@/i18n/i18n';
import { modelLabel, type DraftPeriod, type StrategyDraftView } from '@/lib/strategy-drafts';

type GatedView = StrategyDraftView & { result: NonNullable<StrategyDraftView['result']>; versionId: string };

function percent(value: number, locale: string, signed = false) {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(value / 100);
}

/**
 * A draft that passed every gate: limits first, then the rules, the changes
 * from the user's idea, the settings with their bounds and the backtest next
 * to holding the assets in every period, with no headline return.
 */
export function StrategyDraftResult({ view, canChange, discarding, discardError, onChange, onDiscard }: {
  view: GatedView;
  canChange: boolean;
  discarding: boolean;
  discardError: boolean;
  onChange: () => void;
  onDiscard: () => void;
}) {
  const { locale, t } = useI18n();
  const { card, defaultLimits: limits, periods } = view.result;
  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-[13px] border border-foreground/8 bg-panel-subtle px-3 py-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
          <ShieldIcon aria-hidden className="size-3.5" />
          {t('artifacts.strategyDraft.limitsTitle')}
        </p>
        <p className="mt-1 font-medium">{t('artifacts.strategyDraft.stopsAt', { pct: limits.maxDrawdownPct })}</p>
        <p className="text-xs text-muted">
          {t('artifacts.strategyDraft.positionOrder', {
            pct: limits.maxPositionPct,
            usd: formatCurrency(limits.maxOrderUsd, locale, 0),
          })}
        </p>
      </div>

      <div>
        <p className="font-display text-lg font-semibold">{card.name}</p>
        <p className="mt-1 text-muted">{card.summary}</p>
      </div>

      <div>
        <p className="text-xs font-semibold text-muted">{t('strategies.card.changed')}</p>
        {card.changesFromThesis.length ? (
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            {card.changesFromThesis.map((change) => <li key={change}>{change}</li>)}
          </ul>
        ) : (
          <p className="mt-1">{t('artifacts.strategyDraft.noChanges')}</p>
        )}
      </div>

      {card.params.length ? (
        <div>
          <p className="text-xs font-semibold text-muted">{t('artifacts.strategyDraft.params')}</p>
          <dl className="mt-1.5 space-y-1">
            {card.params.map((param) => (
              <div className="flex flex-wrap items-baseline justify-between gap-x-3" key={param.name}>
                <dt>{param.label}</dt>
                <dd className="font-mono text-xs">
                  {String(param.value)} <span className="text-muted">· {t('artifacts.strategyDraft.paramAllowed', { allowed: param.allowed })}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {periods.length ? <Backtest periods={periods} /> : null}

      <p className="text-xs text-muted">{t('artifacts.strategyDraft.writtenBy', { model: modelLabel(view.authorModel) })}</p>

      <div className="flex flex-wrap gap-2">
        <ButtonLink href={`/app/strategies/${encodeURIComponent(view.versionId)}`} size="sm" variant="primary">
          {t('artifacts.strategyDraft.start')}
        </ButtonLink>
        <Button disabled={!canChange} onClick={onChange} size="sm">
          {t('artifacts.strategyDraft.change')}
        </Button>
        <Button disabled={discarding} onClick={onDiscard} size="sm" variant="ghost">
          {t('artifacts.strategyDraft.discard')}
        </Button>
      </div>
      {discardError ? <p className="text-xs text-danger">{t('artifacts.strategyDraft.discardFailed')}</p> : null}
    </div>
  );
}

function Backtest({ periods }: { periods: DraftPeriod[] }) {
  const { locale, t } = useI18n();
  const cell = (stats: DraftPeriod['strategy'] | DraftPeriod['buyAndHold']) =>
    stats ? (
      <>
        <span className="block">{t('artifacts.strategyDraft.perYear', { pct: percent(stats.cagrPct, locale, true) })}</span>
        <span className="block text-muted">{t('artifacts.strategyDraft.worstDrop', { pct: percent(stats.maxDrawdownPct, locale) })}</span>
      </>
    ) : (
      <span className="text-muted">{t('artifacts.strategyDraft.noData')}</span>
    );
  return (
    <div>
      <p className="text-xs font-semibold text-muted">{t('artifacts.strategyDraft.backtest')}</p>
      <table className="mt-1.5 w-full table-fixed text-left text-xs tabular-nums">
        <thead className="text-muted">
          <tr>
            <th className="w-[34%] py-1 font-medium" scope="col">{t('artifacts.strategyDraft.period')}</th>
            <th className="py-1 font-medium" scope="col">{t('artifacts.strategyDraft.rules')}</th>
            <th className="py-1 font-medium" scope="col">{t('artifacts.strategyDraft.holding')}</th>
          </tr>
        </thead>
        <tbody>
          {periods.map((period) => (
            <tr className="border-t border-foreground/8 align-top" key={period.label}>
              <th className="py-1.5 font-medium" scope="row">{period.label}</th>
              <td className="py-1.5">{cell(period.strategy)}</td>
              <td className="py-1.5">{cell(period.buyAndHold)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1.5 text-xs text-muted">{t('strategies.card.disclaimer')}</p>
    </div>
  );
}
