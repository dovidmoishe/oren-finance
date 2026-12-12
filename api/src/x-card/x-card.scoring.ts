import type { XCardPickRow } from '../database/schema';

/** The model's answer: which listed stock each post points to, plus short themes. */
export interface PostTagging {
  label: string;
  /** `post` 0 is the bio; 1..n are posts, newest first. */
  tags: { post: number; ticker: string }[];
  themes: { ticker: string; theme: string }[];
  /**
   * Companies that fit the person's posts overall, best first. They fill the card's empty
   * slots when posts point to fewer than three companies; their post count is 0.
   */
  related?: string[];
}

export interface CatalogStock {
  assetId: string;
  ticker: string;
  name: string;
  logo?: string;
}

/** A catalog row as the stock catalog lists it. */
export interface CatalogItem {
  id: string;
  ticker?: string;
  name?: string;
  logo?: string;
}

// Real tickers are short: AAPL, BRK.B, BRK-B, POLYMARKET.
const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/;

/**
 * The stocks a card may name. Rows the catalog couldn't name are skipped: their
 * name falls back to the asset id and their ticker to `SOLANA-<MINT>`, which the
 * model would otherwise pick and the card would print.
 */
export function catalogStocks(items: CatalogItem[]): CatalogStock[] {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    const { ticker, name } = item;
    if (!ticker || !name || !TICKER.test(ticker)) return [];
    if (name === item.id) return [];
    if (seen.has(ticker)) return [];
    seen.add(ticker);
    return [
      {
        assetId: item.id,
        ticker,
        name,
        ...(item.logo ? { logo: item.logo } : {}),
      },
    ];
  });
}

export const CARD_PICKS = 3;
export const THEME_MAX = 48;
export const LABEL_MAX = 32;

// Card copy is public and comes from a model reading untrusted posts. It describes what
// someone posts about; it never tells anyone to trade, talks about returns or prices, or
// says anything about Oren. Anything that trips a rule is dropped; the card stays.
// Each entry is matched as a whole word. A few roots are matched inside longer words
// too ("reinvesting", "resell"), with the prefixes spelled out where the bare root
// would hit everyday words ("bestselling", "investigations").
const TRADE_WORDS = [
  '(?:re|over|under|out)?buy\\w*',
  '(?:re|over|under|out)?bought',
  '(?:re|over|under|out|short)?sell\\w*',
  '(?:re|over|under|out)?sold',
  'hold\\w*',
  '\\w*hodl\\w*',
  '\\w*stonks?\\w*',
  'short(?:s|ing|ed)?',
  'long[ -](?:positions?|on|term)',
  'go(?:ing)? long',
  'trad(?:e|es|er|ers|ing)',
  '\\w*invest(?!igat)\\w*',
  'pump(?:s|ed|ing)?',
  'dump(?:s|ed|ing)?',
  'moon(?:s|ing|boys?)?',
  'lambo\\w*',
  'gains?',
  'profit\\w*',
  'returns?',
  'yields?',
  'dividends?',
  'earnings',
  'money',
  'rich',
  'guarantee\\w*',
  'rug(?:s|ged|ging|pull\\w*)?',
  'scam(?:s|med|mers?)?',
  'fraud\\w*',
  'ponzi',
  'prices?',
  'stocks?',
  'shares?',
  'portfolio\\w*',
  'bull(?:s|ish|run)?',
  'bear(?:s|ish)?',
  'undervalued',
  'overvalued',
  'rally\\w*',
  'crash\\w*',
  'skyrocket\\w*',
  'all in',
  'ape[sd]?',
  'fomo',
  'wagmi',
  'ngmi',
  'should',
  'must',
  'oren',
];
// A short denylist of slurs and profanity. The character allowlist below already stops
// most obfuscation (digits, symbols), so spelled-out words are what is left to catch.
const DENYLIST = [
  'fuck\\w*',
  'shit\\w*',
  'bitch\\w*',
  'cunt\\w*',
  'twat\\w*',
  'dicks?',
  'cocks?',
  'puss(?:y|ies)',
  'whore\\w*',
  'slut\\w*',
  'bastard\\w*',
  'asshole\\w*',
  'retard\\w*',
  'nigg(?:a|er)s?',
  'fags?',
  'faggots?',
  'kike\\w*',
  'spics?',
  'chinks?',
  'tranny\\w*',
  'trannies',
  'wetbacks?',
];
// Run on the text with accents stripped, so "séll" reads as "sell".
const BLOCKED_WORDS = new RegExp(
  `\\b(?:${[...TRADE_WORDS, ...DENYLIST].join('|')})\\b`,
  'iu',
);
// Latin letters (accented ones included), spaces and light punctuation only. This rules
// out digits ("10x", "NVDA to 1000"), $ and %, @mentions, #hashtags, URLs, markup and
// emoji (🚀📈) in one check, and also look-alike letters that dodge the word lists:
// other scripts (Cyrillic "Ѕеll"), small capitals ("ꜱᴇʟʟ") and loose combining marks
// ("s̶ell"). NFKC runs first, so an accented letter is one precomposed character.
// Latin-1 and Latin Extended-A letters only, less × ÷ and the dotless ı ("ınvest").
const ALLOWED_CHARS =
  /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u0130\u0132-\u017F '’&,!-]+$/u;

/** A theme or label that is short and descriptive, or undefined so the card hides it. Pure. */
export function cleanCopy(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!text || text.length > max) return undefined;
  if (!ALLOWED_CHARS.test(text) || BLOCKED_WORDS.test(withoutAccents(text)))
    return undefined;
  return text;
}

function withoutAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '');
}

/**
 * Counts each post once for the stock it points to and keeps the top three. Ties go to
 * the stock seen in the most recent post. When posts point to fewer than three stocks,
 * the model's related companies fill the rest, with 0 posts. The model tags; this
 * decides the ranking.
 */
export function rankPicks(
  tagging: PostTagging,
  catalog: CatalogStock[],
  postCount: number,
): XCardPickRow[] {
  const byTicker = new Map(catalog.map((stock) => [stock.ticker, stock]));
  const counts = new Map<
    string,
    { stock: CatalogStock; posts: number; newest: number }
  >();
  const seenPosts = new Set<number>();
  for (const tag of tagging.tags) {
    if (!Number.isInteger(tag.post) || tag.post < 0 || tag.post > postCount)
      continue;
    const stock = byTicker.get(tag.ticker);
    if (seenPosts.has(tag.post) || !stock) continue;
    seenPosts.add(tag.post);
    // The bio (0) ranks as the oldest signal.
    const recency = tag.post === 0 ? Number.MAX_SAFE_INTEGER : tag.post;
    const entry = counts.get(tag.ticker) ?? {
      stock,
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
  const ranked = [...counts.entries()].sort(
    ([tickerA, a], [tickerB, b]) =>
      b.posts - a.posts ||
      a.newest - b.newest ||
      tickerA.localeCompare(tickerB),
  );
  // Related companies fill the card, and make it on their own when no post names a
  // company: most people post about a scene (crypto, AI) more than about products.
  for (const ticker of tagging.related ?? []) {
    const stock = byTicker.get(ticker);
    if (!stock || counts.has(ticker)) continue;
    const entry = { stock, posts: 0, newest: Number.MAX_SAFE_INTEGER };
    counts.set(ticker, entry);
    ranked.push([ticker, entry]);
  }
  return ranked.slice(0, CARD_PICKS).map(([ticker, { stock, ...entry }]) => {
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
