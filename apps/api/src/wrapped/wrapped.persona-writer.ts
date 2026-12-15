import { Inject, Injectable, Logger } from '@nestjs/common';
import type { WrappedPersona, WrappedStats } from '../../types/wrapped';
import {
  InjectOpenAIClient,
  type OpenAIClient,
} from '../agent/openai.provider';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';

export const PERSONA_TITLE_MAX = 28;
export const PERSONA_LINE_MAX = 110;

/** The rule-based type's default title, which the written title must still read as. */
export const PERSONA_TITLES: Record<WrappedPersona, string> = {
  diamond_hands: 'Diamond Hands',
  day_trader: 'Day Trader',
  swing_trader: 'Swing Trader',
  conviction: 'High Conviction',
  degen: 'Certified Degen',
  collector: 'The Collector',
  stacker: 'The Stacker',
  explorer: 'The Explorer',
};

/** The word a written title must keep so it still reads as the rule-based type. */
export const PERSONA_KEYWORDS: Record<WrappedPersona, RegExp> = {
  diamond_hands: /\bdiamond\b/i,
  day_trader: /\bday\s+trader\b/i,
  swing_trader: /\bswing\b/i,
  conviction: /\bconviction\b/i,
  degen: /\bdegen\b/i,
  collector: /\bcollector\b/i,
  stacker: /\bstacker\b/i,
  explorer: /\bexplorer\b/i,
};

/** Numbers spelled out: the copy carries no counts, written or in digits. */
const NUMBER_WORDS =
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred\w*|thousand\w*|million\w*|billion\w*|dozen\w*|twice|thrice|double\w*|triple\w*)\b/i;

/** What a ticker looks like; anything else from token metadata never reaches the model. */
const TICKER = /^[A-Za-z0-9.]{1,10}$/;

/** Outcome, advice and hype words: the copy describes how someone traded, never how it went. */
const BANNED =
  /\b(buy|buys|bought|sell|sells|sold|hold|holds|held|hodl|invest\w*|profit\w*|loss\w*|lose|lost|return\w*|gain\w*|rich|moon\w*|advice|advis\w*|recommend\w*|should|guarantee\w*|win\w*|winner|money|cash|millionaire|lambo)\b/i;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const INSTRUCTIONS = `You name the trading style on a playful "year in trading, wrapped" card.

You get one wallet's already-computed facts for one view (stocks or crypto) and its rule-based trader type. The type is decided; you only phrase it.

Title: 2 to 4 words, at most ${PERSONA_TITLE_MAX} characters, Title Case. It must still clearly read as the given type (keep its key word, e.g. "Swing", "Degen", "Diamond Hands", "Collector", "Stacker", "Day Trader", "Conviction", "Explorer"). You may add one top ticker from the facts or one habit the facts show (night trading, weekends, a busy month). Examples: "Late-Night NVDA Swing Trader", "Weekend BONK Degen", "Steady SOL Stacker".

Line: one sentence, at most ${PERSONA_LINE_MAX} characters, second person ("You ..."), about how they traded, built only from the facts. Playful, never mocking.

Rules: describe how they traded, never how it went. Never use the words buy, sell, hold, invest, profit, loss, return, gain, rich, moon or advice, or any synonym of results or recommendations. No numbers or digits, no $ or %. The only tickers allowed are the ones in the facts. No sensitive traits.`;

export type PersonaWriting = { personaTitle: string; personaLine: string };

/** The only facts the model sees: public counts and shares for one view. Never wallets or amounts. */
export function personaFacts(stats: WrappedStats) {
  return {
    view: stats.kind,
    type: stats.persona,
    typeTitle: PERSONA_TITLES[stats.persona],
    trades: stats.trades,
    buys: stats.buys,
    sells: stats.sells,
    assetsTraded: stats.stocks,
    // Tickers only: names come from token metadata anyone can set.
    topAssets: stats.topStocks
      .filter((stock) => TICKER.test(stock.ticker))
      .map((stock) => ({ ticker: stock.ticker, trades: stock.trades })),
    busiestMonth: stats.busiestMonth
      ? MONTHS[stats.busiestMonth.month - 1]
      : null,
    weekendShare: stats.weekendShare,
    afterMidnightShare: stats.nightShare,
    medianHoldDays: stats.medianHoldDays,
    roundTrips: stats.roundTrips,
  };
}

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean);

/** The model's writing if it passes every rule; null sends the card back to the template copy. */
export function validatePersona(
  value: unknown,
  tickers: readonly string[],
  persona: WrappedPersona,
): PersonaWriting | null {
  if (!value || typeof value !== 'object') return null;
  const { title, line } = value as { title?: unknown; line?: unknown };
  if (typeof title !== 'string' || typeof line !== 'string') return null;
  const personaTitle = title.trim().replace(/\s+/g, ' ');
  const personaLine = line.trim().replace(/\s+/g, ' ');
  const titleWords = words(personaTitle).length;
  if (!personaTitle || personaTitle.length > PERSONA_TITLE_MAX) return null;
  if (titleWords < 2 || titleWords > 4) return null;
  if (!personaLine || personaLine.length > PERSONA_LINE_MAX) return null;
  if (words(personaLine).length < 3) return null;
  if (!PERSONA_KEYWORDS[persona].test(personaTitle)) return null;
  const allowed = new Set(tickers.map((ticker) => ticker.toUpperCase()));
  for (const text of [personaTitle, personaLine]) {
    if (/[\d$%]/.test(text) || BANNED.test(text) || NUMBER_WORDS.test(text))
      return null;
    // Plain words only: no markup and no invisible characters.
    if (/[<>]/.test(text) || [...text].some((char) => char.charCodeAt(0) < 32))
      return null;
    for (const token of text.match(/\b[A-Z]{2,6}\b/g) ?? [])
      if (!allowed.has(token)) return null;
  }
  return { personaTitle, personaLine };
}

/**
 * Asks Oren's model to phrase the rule-based trader type for one view. The type itself is
 * decided in code; the model only writes the title and line, from public facts. Null when
 * the model isn't configured, fails, or writes something the rules reject.
 */
@Injectable()
export class WrappedPersonaWriter {
  private readonly logger = new Logger(WrappedPersonaWriter.name);

  constructor(
    @InjectOpenAIClient() private readonly openai: OpenAIClient,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async write(stats: WrappedStats): Promise<PersonaWriting | null> {
    if (!this.openai) return null;
    const facts = personaFacts(stats);
    try {
      const response = await this.openai.responses.create(
        {
          model: this.env.OPENAI_MODEL,
          instructions: INSTRUCTIONS,
          input: JSON.stringify(facts),
          text: {
            format: {
              type: 'json_schema',
              name: 'wrapped_persona',
              strict: true,
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['title', 'line'],
                properties: {
                  title: { type: 'string' },
                  line: { type: 'string' },
                },
              },
            },
          },
          reasoning: { effort: 'low' },
          max_output_tokens: 2_000,
          store: false,
        },
        { timeout: 20_000, maxRetries: 0 },
      );
      if (response.status !== 'completed') return null;
      const writing = validatePersona(
        JSON.parse(response.output_text),
        facts.topAssets.map((asset) => asset.ticker),
        stats.persona,
      );
      if (!writing)
        this.logger.warn('Wrapped persona writing rejected by the rules');
      return writing;
    } catch (error) {
      this.logger.warn(
        `Wrapped persona writing failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }
}
