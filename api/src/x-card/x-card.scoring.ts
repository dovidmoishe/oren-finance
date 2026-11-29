import type { XCardPickRow } from '../database/schema';

/** The model's answer: which listed stock each post points to, plus short themes. */
export interface PostTagging {
  label: string;
  /** `post` 0 is the bio; 1..n are posts, newest first. */
  tags: { post: number; ticker: string }[];
  themes: { ticker: string; theme: string }[];
}

export interface CatalogStock {
  assetId: string;
  ticker: string;
  name: string;
  logo?: string;
}

export const CARD_PICKS = 3;
export const THEME_MAX = 48;
export const LABEL_MAX = 32;

// Card copy describes what someone posts. It never tells them to trade or talks about returns.
// Everyday words like "buying gear" or "gym gains" pass; investing language does not.
const ADVICE_WORDS =
  /\b(invest\w*|profit\w*|returns?|moon\w*|pump\w*|dump\w*|should|must|stocks?|shares?|portfolio|bullish|bearish|undervalued|overvalued|price targets?|buy the dip|to the moon|hodl\w*|long on|short on)\b/i;

/** A theme or label that is short and descriptive, or undefined so the card hides it. */
export function cleanCopy(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > max || ADVICE_WORDS.test(text)) return undefined;
  if (/https?:|www\.|[@#$<>]/i.test(text)) return undefined;
  return text;
}

/**
 * Counts each post once for the stock it points to and keeps the top three. Ties go to
 * the stock seen in the most recent post. The model tags; this decides the ranking.
 */
export function rankPicks(
  tagging: PostTagging,
  catalog: CatalogStock[],
  postCount: number,
): XCardPickRow[] {
  const byTicker = new Map(catalog.map((stock) => [stock.ticker, stock]));
  const counts = new Map<string, { posts: number; newest: number }>();
  const seenPosts = new Set<number>();
  for (const tag of tagging.tags) {
    if (!Number.isInteger(tag.post) || tag.post < 0 || tag.post > postCount)
      continue;
    if (seenPosts.has(tag.post) || !byTicker.has(tag.ticker)) continue;
    seenPosts.add(tag.post);
    // The bio (0) ranks as the oldest signal.
    const recency = tag.post === 0 ? Number.MAX_SAFE_INTEGER : tag.post;
    const entry = counts.get(tag.ticker) ?? {
      posts: 0,
      newest: Number.MAX_SAFE_INTEGER,
    };
    entry.posts += 1;
    entry.newest = Math.min(entry.newest, recency);
    counts.set(tag.ticker, entry);
  }
  const themes = new Map<string, string>();
  for (const item of tagging.themes) {
    const theme = cleanCopy(item.theme, THEME_MAX);
    if (theme && !themes.has(item.ticker)) themes.set(item.ticker, theme);
  }
  return [...counts.entries()]
    .sort(
      ([tickerA, a], [tickerB, b]) =>
        b.posts - a.posts ||
        a.newest - b.newest ||
        tickerA.localeCompare(tickerB),
    )
    .slice(0, CARD_PICKS)
    .map(([ticker, entry]) => {
      const stock = byTicker.get(ticker)!;
      return {
        assetId: stock.assetId,
        ticker: stock.ticker,
        name: stock.name,
        ...(stock.logo ? { logo: stock.logo } : {}),
        ...(themes.has(ticker) ? { theme: themes.get(ticker) } : {}),
        posts: entry.posts,
      };
    });
}
