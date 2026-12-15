import type {
  AssetRef,
  Params,
  StrategyTestResult,
} from '../../types/strategies';
import type { TestRow } from './strategy-tests.store';

/** Most trades listed per test, so a busy test cannot crowd out the rest of the records. */
const MAX_TRADES = 12;

/** One "Try on history" test, as an agent reads it: what was tested, how it ended and its trades. */
export interface AgentTestRecord {
  testId: string;
  /** A replay of past closes with paper money, never a live or paper run. */
  kind: 'history_test';
  status: TestRow['status'];
  ranAt: string;
  from: string | null;
  to: string | null;
  sessions: number | null;
  assets: string[];
  params: Params;
  /** Whether the test used the agent's current assets and settings. */
  sameSetupAsAgent: boolean;
  /** Null for older records without enough evidence to compare price series. */
  samePricesAsAgent: boolean | null;
  sources: StrategyTestResult['sources'];
  indexSource: StrategyTestResult['indexSource'] | null;
  startingUsd: number;
  endUsd: number | null;
  buyAndHoldEndUsd: number | null;
  costUsd: number | null;
  /** Deepest fall from a high, in percent of that high, at session closes. */
  worstFallPct: number | null;
  fills: number | null;
  skips: number | null;
  stop: StrategyTestResult['stop'];
  summary: string | null;
  error: string | null;
  /** Buys and sells in order, each with the explanation recorded when it happened. */
  trades: {
    session: string;
    kind: 'buy' | 'sell';
    asset: string | null;
    usd: number | null;
    price: number | null;
    costUsd: number | null;
    explanation: string;
  }[];
  /** Set when there were more trades than listed. */
  moreTrades: number;
}

/** The agent's recent tests, newest first, built only from what each test recorded. */
export function agentTestRecords(
  rows: TestRow[],
  agent: {
    assets: string[];
    params: Params;
    refs: Record<string, AssetRef> | null;
  },
): AgentTestRecord[] {
  return rows.map((row) => {
    const result = row.result;
    const sources = result?.sources ?? row.sources ?? [];
    const trades = (result?.days ?? []).flatMap((day) =>
      day.plays.flatMap((play) =>
        play.kind === 'buy' || play.kind === 'sell'
          ? [
              {
                session: day.session,
                kind: play.kind,
                asset: play.asset,
                usd: play.usd,
                price: play.price,
                costUsd: play.costUsd,
                explanation: play.explanation,
              },
            ]
          : [],
      ),
    );
    return {
      testId: row.id,
      kind: 'history_test',
      status: row.status,
      ranAt: row.createdAt.toISOString(),
      from: result?.window.from ?? row.windowStart,
      to: result?.window.to ?? row.windowEnd,
      sessions: result?.window.sessions ?? null,
      assets: row.assets,
      params: row.params,
      sameSetupAsAgent:
        sameSet(row.assets, agent.assets) &&
        sameParams(row.params, agent.params),
      sources,
      samePricesAsAgent: compareSources(sources, agent.assets, agent.refs),
      indexSource: result?.indexSource ?? null,
      startingUsd: row.startingUsd,
      endUsd: result?.endUsd ?? null,
      buyAndHoldEndUsd: result?.buyAndHoldEndUsd ?? null,
      costUsd: result?.costUsd ?? null,
      worstFallPct: result ? worstFallPct(result) : null,
      fills: result?.fills ?? null,
      skips: result?.skips ?? null,
      stop: result?.stop ?? null,
      summary: row.summary,
      error: row.error,
      trades: trades.slice(0, MAX_TRADES),
      moreTrades: Math.max(0, trades.length - MAX_TRADES),
    };
  });
}

/** Deepest fall from the highest close-to-date worth, in percent; 0 when it never fell. */
export function worstFallPct(
  result: Pick<StrategyTestResult, 'days' | 'startingUsd'>,
) {
  let peak = result.startingUsd;
  let worst = 0;
  for (const day of result.days) {
    peak = Math.max(peak, day.equityUsd);
    if (peak > 0) worst = Math.max(worst, (peak - day.equityUsd) / peak);
  }
  return Math.round(worst * 1000) / 10;
}

function sameSet(a: string[], b: string[]) {
  const set = new Set(b.map((x) => x.toUpperCase()));
  return a.length === set.size && a.every((x) => set.has(x.toUpperCase()));
}

function sameParams(a: Params, b: Params) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => a[k] === b[k]);
}

/** Ignore when a source was pinned. A change of token or feed matters even with identical tickers. */
export function compareSources(
  sources: StrategyTestResult['sources'],
  assets: string[],
  refs: Record<string, AssetRef> | null,
): boolean | null {
  if (!refs || !sources.length || assets.some((asset) => !refs[asset]))
    return null;
  if (
    !sameSet(
      assets,
      sources.map((s) => s.asset),
    )
  )
    return false;
  return sources.every(({ asset, source, coingeckoId, mint }) => {
    const ref = refs[asset];
    if (!ref) return false;
    const coin = ref.price?.coingeckoId ?? ref.coingeckoId;
    if (!coin) return source === 'tokens';
    return (
      source === 'coingecko' &&
      coin === coingeckoId &&
      (!ref.price?.mint || ref.price.mint === mint)
    );
  });
}
