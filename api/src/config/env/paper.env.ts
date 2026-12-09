import { flag, list, text } from '../env-fields';

/** The paper trading lab (`src/paper`) and strategy paper runs (`src/strategies`). */
export interface PaperEnv {
  /** Runs the paper trading lab's background worker and routes. */
  PAPER_TRADING_ENABLED: boolean;
  /** Steps strategy paper runs (`src/strategies/runner.ts`) in the background. */
  STRATEGY_PAPER_ENABLED: boolean;
  /**
   * Signed-in user ids (Privy DIDs) who get strategies while
   * STRATEGY_PAPER_ENABLED is off, for trying them in production first.
   */
  STRATEGY_USERS: string[];
  /** Model for the paper trader's entry reviews. Defaults to a larger model than chat. */
  PAPER_AI_MODEL: string;
  /**
   * Cached daily history the strategy gates read when drafting from chat
   * (`src/strategies/history-cache.ts`), relative to the API's working
   * directory. Drafting stays off for tickers without a cache file.
   */
  STRATEGY_HISTORY_DIR: string;
}

export const paperFields = {
  PAPER_TRADING_ENABLED: flag(false),
  STRATEGY_PAPER_ENABLED: flag(false),
  STRATEGY_USERS: list(),
  PAPER_AI_MODEL: text().transform((value) => value || 'gpt-5.5'),
  STRATEGY_HISTORY_DIR: text().transform(
    (value) => value || '.cache/paper-backtest',
  ),
};
