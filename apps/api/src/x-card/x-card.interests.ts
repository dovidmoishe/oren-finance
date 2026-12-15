import { X_CARD_INTERESTS, type XCardInterest } from '../../types/x-card';
import type { XCardPickRow } from '../database/schema';
import { CARD_PICKS, type CatalogStock } from './x-card.scoring';

/**
 * The companies behind each interest, in order of preference. The first one Oren lists
 * (and that isn't already on the card) is picked, so the card is instant and costs nothing.
 */
const INTEREST_STOCKS: Record<XCardInterest, string[]> = {
  ai: ['NVDA', 'MSFT', 'GOOGL', 'META', 'PLTR', 'AMD'],
  gaming: ['TTWO', 'RBLX', 'EA', 'SONY', 'NTDOY', 'MSFT'],
  coffee: ['SBUX', 'KDP', 'NSRGY'],
  evs: ['TSLA', 'RIVN', 'GM', 'F'],
  music: ['SPOT', 'LYV', 'UMG'],
  movies: ['NFLX', 'DIS', 'WBD'],
  travel: ['ABNB', 'BKNG', 'UBER', 'EXPE'],
  fitness: ['NKE', 'LULU', 'PTON'],
  food: ['MCD', 'CMG', 'DASH', 'SBUX'],
  crypto: ['COIN', 'MSTR', 'CRCL', 'HOOD'],
  space: ['SPCX', 'RKLB', 'ASTS'],
  shopping: ['AMZN', 'SHOP', 'COST', 'WMT'],
  gadgets: ['AAPL', 'GOOGL', 'SONY'],
  sports: ['NKE', 'DIS', 'DKNG'],
  social: ['META', 'RDDT', 'SNAP', 'PINS'],
  chips: ['AMD', 'TSM', 'AVGO', 'MU', 'INTC', 'NVDA'],
};

const INTEREST_IDS = new Set<string>(
  X_CARD_INTERESTS.map((interest) => interest.id),
);

export function isInterest(value: unknown): value is XCardInterest {
  return typeof value === 'string' && INTEREST_IDS.has(value);
}

/** The interest's English label, lowercased except for "AI". */
function interestName(id: XCardInterest): string {
  const label =
    X_CARD_INTERESTS.find((interest) => interest.id === id)?.label ?? id;
  return label === 'AI' ? label : label.toLowerCase();
}

/** Three distinct interests, or null. */
export function parseInterests(value: unknown): XCardInterest[] | null {
  if (!Array.isArray(value) || value.length !== CARD_PICKS) return null;
  if (!value.every(isInterest)) return null;
  const unique = [...new Set(value)];
  return unique.length === CARD_PICKS ? unique : null;
}

export function interestPicks(
  interests: XCardInterest[],
  catalog: CatalogStock[],
): XCardPickRow[] {
  const byTicker = new Map(catalog.map((stock) => [stock.ticker, stock]));
  const used = new Set<string>();
  return interests.flatMap((interest) => {
    const stock = INTEREST_STOCKS[interest]
      .filter((candidate) => !used.has(candidate))
      .map((candidate) => byTicker.get(candidate))
      .find((candidate) => candidate !== undefined);
    if (!stock) return [];
    used.add(stock.ticker);
    return [
      {
        assetId: stock.assetId,
        ticker: stock.ticker,
        name: stock.name,
        ...(stock.logo ? { logo: stock.logo } : {}),
        theme: `picked ${interestName(interest)}`,
        posts: 0,
      },
    ];
  });
}

/** "Into AI, coffee and gaming", or "Into AI and more" when that runs long. */
export function interestLabel(interests: XCardInterest[]): string {
  const names = interests.map(interestName);
  const full = `Into ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return full.length <= 32 ? full : `Into ${names[0]} and more`;
}
