import { BasketProposal } from '@/components/trading/basket-proposal';
import { formatCurrency } from '@/components/ui';
import type { ArtifactEntry } from './types';

export const basketArtifact: ArtifactEntry<'basket'> = {
  Card: ({ artifact, onReviewBasket }) => <BasketProposal basket={artifact.data} onReview={onReviewBasket} />,
  chipLabel: (artifact, locale, t) => t('artifacts.chipBasket', { value: formatCurrency(artifact.data.totalAmountUsd, locale) }),
};
