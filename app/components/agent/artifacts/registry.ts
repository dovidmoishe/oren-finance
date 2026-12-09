import { analysisArtifact } from './analysis-card';
import { basketArtifact } from './basket-card';
import { bitgetMarketArtifact } from './bitget-market-card';
import { copyPortfolioArtifact } from './copy-portfolio-card';
import { limitOrderArtifact } from './limit-order-card';
import { limitOrdersArtifact } from './limit-orders-card';
import { opportunitiesArtifact } from './opportunities-card';
import { portfolioArtifact } from './portfolio-card';
import { preparedActionArtifact } from './prepared-action-card';
import { quoteArtifact } from './quote-card';
import { researchArtifact } from './research-card';
import { stockArtifact } from './stock-card';
import { strategyDraftArtifact } from './strategy-draft-card';
import { strategyRunProposalArtifact } from './strategy-run-proposal-card';
import { tradingCalendarArtifact } from './trading-calendar-card';
import { tradingCalendarDayArtifact } from './trading-calendar-day-card';
import type { ArtifactEntry, ArtifactOf, ArtifactRegistry, ArtifactType } from './types';
import { vaultsArtifact } from './vaults-card';

/** Every artifact type the agent can return. A new type fails to compile until it is added here. */
export const artifactRegistry: ArtifactRegistry = {
  research: researchArtifact,
  portfolio: portfolioArtifact,
  stock: stockArtifact,
  bitget_market: bitgetMarketArtifact,
  analysis: analysisArtifact,
  opportunities: opportunitiesArtifact,
  quote: quoteArtifact,
  limit_order: limitOrderArtifact,
  limit_orders: limitOrdersArtifact,
  prepared_swap: preparedActionArtifact(),
  basket: basketArtifact,
  prepared_basket: preparedActionArtifact(),
  prepared_lock: preparedActionArtifact(),
  prepared_unlock: preparedActionArtifact(),
  copy_portfolio_proposal: copyPortfolioArtifact,
  trading_calendar: tradingCalendarArtifact,
  trading_calendar_day: tradingCalendarDayArtifact,
  vaults: vaultsArtifact,
  strategy_draft: strategyDraftArtifact,
  strategy_run_proposal: strategyRunProposalArtifact,
};

/** The entry for this artifact's own type, typed to that artifact. */
export function artifactEntry<K extends ArtifactType>(artifact: ArtifactOf<K>): ArtifactEntry<K> {
  return artifactRegistry[artifact.type as K];
}
