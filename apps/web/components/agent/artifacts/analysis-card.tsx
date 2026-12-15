import { ChartLine as ChartLineIcon } from 'lucide-react';
import { TechnicalBriefPanel } from '@/components/stock/technical-brief-panel';
import { useI18n } from '@/i18n/i18n';
import { ArtifactShell, Metric } from './artifact-shell';
import { formatPercentSignal, formatSignal } from './format';
import type { ArtifactEntry } from './types';

export const analysisArtifact: ArtifactEntry<'analysis'> = {
  Card: function AnalysisCard({ artifact, density }) {
    const { locale, t } = useI18n();
    const analysis = artifact.data;
    return (
      <ArtifactShell icon={ChartLineIcon} label={t('artifacts.analysis')} tone="lavender">
        <div>
          <p className="font-display text-xl font-semibold">{analysis.ticker}</p>
          <p className="mt-1 text-xs capitalize text-muted">
            {analysis.riskLabel ? t('artifacts.riskLevel', { risk: analysis.riskLabel }) : t('artifacts.riskUnavailable')}
          </p>
        </div>
        {analysis.summary ? (
          <p className="mt-3 text-xs leading-5 text-muted">{analysis.summary}</p>
        ) : null}
        <details className="mt-3 rounded-[15px] border border-foreground/8 bg-panel/40 px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-muted">{t('artifacts.showDetails')}</summary>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{t('artifacts.orenScore')}</p>
            <span className="font-display text-lg font-semibold">{Math.round(analysis.opportunityScore)}</span>
          </div>
          {analysis.technicalBrief ? (
            <div className="mt-3 border-t border-foreground/8 pt-3">
              <TechnicalBriefPanel brief={analysis.technicalBrief} compact={density !== 'rail'} />
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Metric label={t('artifacts.rsi')} value={formatSignal(analysis.signals.rsi14, locale)} />
              <Metric label={t('artifacts.momentum30d')} value={formatPercentSignal(analysis.signals.momentum30d, locale)} />
              <Metric label={t('artifacts.volatility30d')} value={formatPercentSignal(analysis.signals.volatility30d, locale)} />
            </div>
          )}
          {analysis.highlights.length ? (
            <div className="mt-3 border-t border-foreground/8 pt-3">
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t('artifacts.signals')}
              </p>
              <ul className="space-y-1.5 text-xs leading-5">
              {analysis.highlights.slice(0, 3).map((highlight) => (
                <li className="flex gap-2" key={highlight}>
                  <span aria-hidden>•</span><span>{highlight}</span>
                </li>
              ))}
              </ul>
            </div>
          ) : null}
          <p className="mt-3 text-[11px] leading-4 text-muted">
            {t('artifacts.riskNote', { risk: analysis.riskLabel ?? t('artifacts.unclassified') })}
          </p>
        </details>
      </ArtifactShell>
    );
  },
  chipLabel: (artifact, _locale, t) => t('artifacts.chipAnalysis', { ticker: artifact.data.ticker }),
};
