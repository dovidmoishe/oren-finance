'use client';

import {
  Activity as ActivityIcon,
  ArrowUpRight as ArrowUpRightIcon,
  BriefcaseBusiness as BriefcaseBusinessIcon,
  ChartLine as ChartLineIcon,
  Clock as ClockIcon,
  ArrowLeftRight as ArrowLeftRightIcon,
  Vault as VaultIcon,
  type LucideIcon,
} from "lucide-react";
import { InterfaceIcon } from "@/components/ui/interface-icon";

import Link from 'next/link';
import { useEffect } from 'react';
import type {
  AgentArtifact,
  AgentArtifactDensity,
  BasketResponse,
  LimitOrderProposal,
  QuoteResponse,
} from '@/types';
import { TechnicalBriefPanel } from '@/components/stock/technical-brief-panel';
import { Button, cn, formatCurrency, formatDateTime, formatNumber, formatPercent, formatRatioPercent, formatSignedPercent } from '@/components/ui';
import { useI18n, type Translate } from '@/i18n/i18n';
import { useQuoteRefresh } from '@/hooks/use-quote-refresh';
import { useExecutionStore } from '@/store';
import { BasketProposal } from '@/components/trading/basket-proposal';
import { MarketSessionNotice } from '@/components/trading/market-session-notice';

interface AgentArtifactsProps {
  artifacts: AgentArtifact[];
  density?: AgentArtifactDensity;
  onReviewQuote: (quote: QuoteResponse) => void;
  onReviewBasket: (basket: BasketResponse) => void;
  onReviewLimitOrder: (proposal: LimitOrderProposal) => void;
  onNavigate?: () => void;
}

export function AgentArtifacts({
  artifacts,
  density = 'inline',
  onReviewQuote,
  onReviewBasket,
  onReviewLimitOrder,
  onNavigate,
}: AgentArtifactsProps) {
  const { locale, t } = useI18n();
  if (density === 'chips') {
    return (
      <div className="mt-3 flex flex-wrap gap-1.5">
        {artifacts.map((artifact, index) => (
          <span
            className="rounded-full border border-border bg-panel-subtle px-2.5 py-1 text-[11px] font-semibold text-muted"
            key={`${artifact.type}-${index}`}
          >
            {artifactChipLabel(artifact, locale, t)}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className={cn('mt-3', density === 'rail' ? 'space-y-4' : 'space-y-3')}>
      {artifacts.map((artifact, index) => (
        <AgentArtifactCard
          artifact={artifact}
          density={density}
          key={`${artifact.type}-${index}`}
          onNavigate={onNavigate}
          onReviewBasket={onReviewBasket}
          onReviewLimitOrder={onReviewLimitOrder}
          onReviewQuote={onReviewQuote}
        />
      ))}
    </div>
  );
}

function AgentArtifactCard({
  artifact,
  density = 'inline',
  onReviewQuote,
  onReviewBasket,
  onReviewLimitOrder,
  onNavigate,
}: {
  artifact: AgentArtifact;
  density?: AgentArtifactDensity;
  onReviewQuote: (quote: QuoteResponse) => void;
  onReviewBasket: (basket: BasketResponse) => void;
  onReviewLimitOrder: (proposal: LimitOrderProposal) => void;
  onNavigate?: () => void;
}) {
  const { locale, timeZone, t } = useI18n();
  switch (artifact.type) {
    case 'research': {
      const report = artifact.data;
      return <div className="rounded-2xl border border-border bg-panel p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('artifacts.research')}</p>
        <h3 className="mt-1 font-display text-base font-semibold">{report.name} · {report.ticker}</h3>
        <p className="mt-2 text-sm leading-6 text-muted">{report.analysis.data?.summary ?? t('artifacts.analysisUnavailable')}</p>
        <p className="mt-2 text-xs text-muted">{report.opinions.data ? t('artifacts.writers', { count: report.opinions.data.distinctAuthors, coverage: report.opinions.data.coverage }) : t('artifacts.writersUnavailable')}{report.portfolio.data ? ` · ${t('artifacts.portfolioShare', { percent: formatRatioPercent(report.portfolio.data.allocationPercent / 100, locale, 1) })}` : ''}</p>
        <Link className="mt-3 inline-block text-sm font-medium underline-offset-2 hover:underline" href={`/app/stocks/${encodeURIComponent(report.assetId)}`} onClick={onNavigate}>{t('artifacts.openResearch')}</Link>
      </div>;
    }
    case 'portfolio': {
      const portfolio = artifact.data;
      return (
        <ArtifactShell icon={BriefcaseBusinessIcon} label={t('artifacts.portfolio')} tone="pink">
          <p className="font-display text-2xl font-semibold">
            {formatCurrency(portfolio.totalValueUsd, locale)}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <Metric label={t('artifacts.available')} value={formatCurrency(portfolio.availableValueUsd, locale)} />
            <Metric label={t('artifacts.locked')} value={formatCurrency(portfolio.lockedValueUsd, locale)} />
          </div>
          {portfolio.positions.length ? (
            <div className="mt-3 space-y-2 border-t border-foreground/8 pt-3">
              {portfolio.positions.slice(0, 3).map((position) => (
                <div className="flex items-center justify-between text-xs" key={position.assetId}>
                  <span className="font-semibold">{position.ticker}</span>
                  <span className="font-mono">
                    {formatCurrency(position.valueUsd, locale)} ·{' '}
                    {formatRatioPercent(portfolio.totalValueUsd > 0 ? position.valueUsd / portfolio.totalValueUsd : 0, locale, 0)}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </ArtifactShell>
      );
    }
    case 'stock': {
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
    }
    case 'analysis': {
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
    }
    case 'bitget_market': {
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
    }
    case 'opportunities':
      return (
        <ArtifactShell icon={ChartLineIcon} label={t('artifacts.topOpportunities')} tone="yellow">
          <div className="space-y-2">
            {artifact.data.slice(0, 5).map((stock, index) => (
              <Link
                className="flex items-center justify-between rounded-[14px] bg-panel/70 px-3 py-2 text-xs hover:bg-panel"
                href={`/app/stocks/${stock.assetId}`}
                key={stock.assetId}
                onClick={onNavigate}
              >
                <span><span className="mr-2 text-muted">{index + 1}</span><strong>{stock.ticker}</strong></span>
                <span className="font-mono font-semibold">{Math.round(stock.opportunityScore ?? 0)}</span>
              </Link>
            ))}
          </div>
        </ArtifactShell>
      );
    case 'quote':
      return <QuoteArtifact key={artifact.data.id} onReview={onReviewQuote} quote={artifact.data} />;
    case 'limit_order':
      return (
        <ArtifactShell icon={ArrowLeftRightIcon} label={t('artifacts.limitProposal')} tone="lavender">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.12em] text-muted">
                {artifact.data.side === 'buy' ? t('artifacts.buyLimit') : t('artifacts.sellLimit')}
              </p>
              <p className="font-display text-xl font-semibold">{artifact.data.ticker}</p>
            </div>
            <p className="font-mono text-sm font-semibold">
              {formatCurrency(artifact.data.limitPriceUsd, locale)}
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-foreground/8 pt-3 text-xs">
            <span className="text-muted">{t('artifacts.notional')}</span>
            <span className="font-mono">{formatCurrency(artifact.data.amountUsd, locale)}</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-muted">{t('artifacts.ifFilled')}</span>
            <span className="font-mono">
              {formatNumber(artifact.data.takingAmount, locale, 6)} {artifact.data.outputSymbol}
            </span>
          </div>
          <MarketSessionNotice session={artifact.data.marketSession} variant="note" />
          {artifact.data.wouldFillImmediately ? (
            <p className="mt-3 rounded-[13px] bg-panel/60 px-3 py-2 text-[11px] leading-4 text-muted">
              {t('artifacts.throughMarket')}
            </p>
          ) : null}
          <Button
            className="mt-4 w-full"
            onClick={() => onReviewLimitOrder(artifact.data)}
            variant="primary"
          >
            {t('artifacts.reviewLimit')}
          </Button>
        </ArtifactShell>
      );
    case 'limit_orders':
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
    case 'basket':
      return (
        <BasketProposal basket={artifact.data} onReview={onReviewBasket} />
      );
    case 'copy_portfolio_proposal':
      return (
        <ArtifactShell icon={BriefcaseBusinessIcon} label={t('artifacts.copyPortfolio')} tone="lavender">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs text-muted">{t('artifacts.copying', { name: artifact.data.source.displayName })}</p>
              <p className="font-display text-xl font-semibold">{formatCurrency(artifact.data.amountUsd, locale)}</p>
            </div>
            <span className="rounded-full bg-panel/75 px-2 py-1 text-xs font-semibold">
              {t('artifacts.stockCount', { count: artifact.data.allocations.length })}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {artifact.data.allocations.map((allocation) => (
              <span className="rounded-full bg-panel/75 px-2 py-1 text-[11px] font-semibold" key={allocation.assetId}>
                {allocation.ticker} {formatRatioPercent(allocation.weightPercent / 100, locale, 0)}
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-muted">{artifact.data.riskCopy}</p>
          <MarketSessionNotice session={artifact.data.basket.marketSession} variant="note" />
          <Button className="mt-4 w-full" onClick={() => onReviewBasket(artifact.data.basket)} variant="primary">
            {t('artifacts.reviewCopy')}
          </Button>
        </ArtifactShell>
      );
    case 'trading_calendar':
      return (
        <ArtifactShell icon={ChartLineIcon} label={t('artifacts.tradingCalendar')} tone="yellow">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs text-muted">{artifact.data.range.month ?? t('artifacts.rangeTo', { start: artifact.data.range.start ?? '', end: artifact.data.range.end ?? '' })}</p>
              <p className="font-display text-xl font-semibold">
                {formatCurrency(artifact.data.days.reduce((sum, day) => sum + day.pnlUsd, 0), locale)}
              </p>
            </div>
            <span className="rounded-full bg-panel/75 px-2 py-1 text-xs font-semibold">
              {t('artifacts.dayCount', { count: artifact.data.days.filter((day) => day.hasData).length })}
            </span>
          </div>
          <Link className="mt-4 inline-flex items-center gap-1 text-xs font-semibold" href="/app/calendar">
            {t('artifacts.openCalendar')} <ArrowUpRightIcon size={13} strokeWidth={1.5} />
          </Link>
        </ArtifactShell>
      );
    case 'trading_calendar_day':
      return (
        <ArtifactShell icon={ActivityIcon} label={t('artifacts.calendarDay')} tone="plain">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs text-muted">{artifact.data.date}</p>
              <p className="font-display text-xl font-semibold">{formatCurrency(artifact.data.summary.pnlUsd, locale)}</p>
            </div>
            <span className={cn('rounded-full px-2 py-1 text-xs font-semibold', artifact.data.summary.pnlUsd >= 0 ? 'bg-accent-yellow' : 'bg-accent-pink')}>
              {formatSignedPercent(artifact.data.summary.returnPct, locale)}
            </span>
          </div>
          {artifact.data.contributors.length ? (
            <div className="mt-3 space-y-2 border-t border-foreground/8 pt-3">
              {artifact.data.contributors.slice(0, 3).map((item) => (
                <div className="flex items-center justify-between text-xs" key={item.assetId}>
                  <span className="font-semibold">{item.ticker}</span>
                  <span className="font-mono">{formatCurrency(item.valueChangeUsd, locale)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </ArtifactShell>
      );
        case 'vaults': {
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
    }
case 'prepared_swap':
    case 'prepared_basket':
    case 'prepared_lock':
    case 'prepared_unlock':
      return (
        <ArtifactShell icon={VaultIcon} label={t('artifacts.preparedAction')} tone="plain">
          <p className="text-sm font-semibold">{t('artifacts.walletReview')}</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            {t('artifacts.preparedNote')}
          </p>
        </ArtifactShell>
      );
  }
}

function QuoteArtifact({
  quote,
  onReview,
}: {
  quote: QuoteResponse;
  onReview: (quote: QuoteResponse) => void;
}) {
  const { locale, t } = useI18n();
  const seedQuote = useExecutionStore((state) => state.seedQuote);
  const storeQuote = useExecutionStore((state) => state.quote);
  const {
    secondsLeft,
    expired,
    isRefreshingQuote,
    refreshFailed,
    refreshQuote,
  } = useQuoteRefresh({
    enabled: true,
    seedQuote: quote,
  });

  useEffect(() => {
    seedQuote(quote);
  }, [quote, seedQuote]);

  const liveQuote =
    storeQuote?.id === quote.id ||
    (storeQuote?.assetId === quote.assetId &&
      storeQuote?.side === quote.side &&
      storeQuote?.amountUsd === quote.amountUsd)
      ? storeQuote
      : quote;

  return (
    <ArtifactShell icon={ArrowLeftRightIcon} label={t('artifacts.executableQuote')} tone="yellow">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.12em] text-muted">{liveQuote.side === 'buy' ? t('artifacts.buy') : t('artifacts.sell')}</p>
          <p className="font-display text-xl font-semibold">{liveQuote.ticker}</p>
        </div>
        <p className="font-mono text-sm font-semibold">{formatCurrency(liveQuote.amountUsd, locale)}</p>
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-foreground/8 pt-3 text-xs">
        <span className="text-muted">{t('artifacts.estimatedReceive')}</span>
        <span className="font-mono">{formatNumber(liveQuote.outputAmount, locale, 6)} {liveQuote.outputSymbol}</span>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-muted">{t('artifacts.priceImpact')}</span>
        <span className="font-mono">{formatPercent(liveQuote.priceImpactPercent, locale, false)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-muted">{t('artifacts.quoteExpiry')}</span>
        <span className="font-mono">
          {isRefreshingQuote
            ? t('artifacts.updating')
            : expired
              ? t('artifacts.refreshing')
              : t('artifacts.secondsLeft', { seconds: secondsLeft })}
        </span>
      </div>
      <MarketSessionNotice session={liveQuote.marketSession} variant="note" />
      <p className="mt-3 rounded-[13px] bg-panel/60 px-3 py-2 text-[11px] leading-4 text-muted">
        {refreshFailed
          ? t('artifacts.refreshFailed')
          : isRefreshingQuote || expired
            ? t('artifacts.updatingRoute')
            : t('artifacts.liveQuoteNote')}
      </p>
      {refreshFailed ? (
        <Button
          className="mt-4 w-full"
          onClick={() => void refreshQuote()}
          variant="secondary"
        >
          <ClockIcon size={15} strokeWidth={1.5} />
          {t('artifacts.retryRefresh')}
        </Button>
      ) : (
        <Button
          className="mt-4 w-full"
          disabled={isRefreshingQuote || expired}
          onClick={() => onReview(liveQuote)}
          variant="primary"
        >
          <InterfaceIcon
            icon={isRefreshingQuote || expired ? ClockIcon : ArrowLeftRightIcon}
            size={15}
            strokeWidth={1.5}
          />
          {isRefreshingQuote || expired ? t('artifacts.updatingQuote') : t('artifacts.reviewQuote')}
        </Button>
      )}
    </ArtifactShell>
  );
}

function ArtifactShell({
  icon,
  label,
  tone,
  children,
}: {
  icon: LucideIcon;
  label: string;
  tone: 'plain' | 'pink' | 'yellow' | 'lavender';
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'rounded-[20px] border border-foreground/8 p-4 shadow-[0_12px_34px_rgb(18_15_11/0.05)]',
        tone === 'plain' && 'bg-panel',
        tone === 'pink' && 'bg-accent-pink-soft',
        tone === 'yellow' && 'bg-tone-yellow',
        tone === 'lavender' && 'bg-tone-lavender',
      )}
    >
      <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
        <InterfaceIcon icon={icon} size={13} strokeWidth={1.5} />
        {label}
      </div>
      {children}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-panel/70 p-3">
      <p className="text-muted">{label}</p>
      <p className="mt-1 font-mono font-semibold text-foreground">{value}</p>
    </div>
  );
}

function formatSignal(value: number | undefined, locale: string) {
  return formatNumber(value, locale, 1);
}

function formatPercentSignal(value: number | undefined, locale: string) {
  return formatSignedPercent(value, locale, { maximumFractionDigits: 1 });
}

function artifactChipLabel(artifact: AgentArtifact, locale: string, t: Translate): string {
  switch (artifact.type) {
    case 'research':
      return t('artifacts.chipResearch', { ticker: artifact.data.ticker });
    case 'portfolio':
      return t('artifacts.chipPortfolio', { value: formatCurrency(artifact.data.totalValueUsd, locale) });
    case 'stock':
      return artifact.data.ticker;
    case 'analysis':
      return t('artifacts.chipAnalysis', { ticker: artifact.data.ticker });
    case 'bitget_market':
      return t('artifacts.chipBitget', {
        symbol: artifact.data.symbol ? formatBitgetSymbol(artifact.data.symbol) : artifact.data.ticker,
      });
    case 'opportunities':
      return t('artifacts.chipOpportunities', { count: artifact.data.length });
    case 'quote':
      return t(artifact.data.side === 'buy' ? 'artifacts.chipBuy' : 'artifacts.chipSell', { ticker: artifact.data.ticker });
    case 'limit_order':
      return t(artifact.data.side === 'buy' ? 'artifacts.chipBuyLimit' : 'artifacts.chipSellLimit', { ticker: artifact.data.ticker });
    case 'limit_orders':
      return t('artifacts.chipLimitOrders', { count: artifact.data.length });
    case 'basket':
      return t('artifacts.chipBasket', { value: formatCurrency(artifact.data.totalAmountUsd, locale) });
    case 'copy_portfolio_proposal':
      return t('artifacts.chipCopy', { name: artifact.data.source.displayName });
    case 'trading_calendar':
      return t('artifacts.tradingCalendar');
    case 'trading_calendar_day':
      return artifact.data.date;
    case 'vaults':
      return t('artifacts.vaultPositions');
    case 'prepared_swap':
    case 'prepared_basket':
    case 'prepared_lock':
    case 'prepared_unlock':
      return t('artifacts.preparedAction');
  }
}

function formatBitgetSymbol(symbol: string): string {
  const normalized = symbol.toUpperCase();
  const base = normalized.endsWith('USDT') ? normalized.slice(0, -4) : normalized;
  const realityTicker = base.startsWith('R') ? `r${base.slice(1)}` : base;
  return normalized.endsWith('USDT') ? `${realityTicker}/USDT` : realityTicker;
}

function formatSession(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}
