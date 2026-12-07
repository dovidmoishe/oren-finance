import type { ComponentType } from 'react';
import type { AgentArtifact, AgentArtifactDensity, BasketResponse, LimitOrderProposal, QuoteResponse } from '@/types';
import type { Translate } from '@/i18n/i18n';

export type ArtifactType = AgentArtifact['type'];
export type ArtifactOf<K extends ArtifactType> = Extract<AgentArtifact, { type: K }>;

export interface ArtifactHandlers {
  onReviewQuote: (quote: QuoteResponse) => void;
  onReviewBasket: (basket: BasketResponse) => void;
  onReviewLimitOrder: (proposal: LimitOrderProposal) => void;
  onNavigate?: () => void;
}

export interface ArtifactCardProps<K extends ArtifactType> extends ArtifactHandlers {
  artifact: ArtifactOf<K>;
  density: AgentArtifactDensity;
}

/** One artifact type: its card and the short label it shows as a chip. */
export interface ArtifactEntry<K extends ArtifactType> {
  Card: ComponentType<ArtifactCardProps<K>>;
  chipLabel: (artifact: ArtifactOf<K>, locale: string, t: Translate) => string;
}

export type ArtifactRegistry = { [K in ArtifactType]: ArtifactEntry<K> };
