'use client';

import type {
  AgentArtifact,
  AgentArtifactDensity,
  BasketResponse,
  LimitOrderProposal,
  QuoteResponse,
} from '@/types';
import { cn } from '@/components/ui';
import { useI18n, type Translate } from '@/i18n/i18n';
import { artifactEntry } from './artifacts/registry';
import type { ArtifactHandlers } from './artifacts/types';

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
  ...handlers
}: {
  artifact: AgentArtifact;
  density?: AgentArtifactDensity;
} & ArtifactHandlers) {
  const { Card } = artifactEntry(artifact);
  return <Card artifact={artifact} density={density} {...handlers} />;
}

function artifactChipLabel(artifact: AgentArtifact, locale: string, t: Translate): string {
  return artifactEntry(artifact).chipLabel(artifact, locale, t);
}
