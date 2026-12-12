import { Injectable } from '@nestjs/common';
import type { UniverseEntry } from '../../../strategies/history-refresh';
import { StrategyDraftService } from '../../../strategies/strategy-drafts.service';
import type { DripCaller } from '../../../drip/drip-access';
import {
  nullableStringSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { optionalString } from '../tool-input';
import { StrategyToolAccess } from './strategy-tool-access';

const YEAR_MS = 365.25 * 86_400_000;

const years = (e: UniverseEntry) =>
  e.from && e.to
    ? Math.round(((Date.parse(e.to) - Date.parse(e.from)) / YEAR_MS) * 10) / 10
    : null;

/** Most liquid first; benchmarks and unindexed tickers after, by ticker. */
const byLiquidity = (a: UniverseEntry, b: UniverseEntry) =>
  (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1) ||
  a.ticker.localeCompare(b.ticker);

@Injectable()
export class ListStrategyAssetsTool implements AgentTool {
  readonly name = 'listStrategyAssets';
  readonly activity = {
    running: 'Finding stocks for the strategy',
    done: 'Found stocks for the strategy',
  };
  readonly terminalSafe = true;
  readonly definition = tool(
    this.name,
    "List the stocks and ETFs a strategy can use: every one Oren has long enough daily price history for to test it. Each row is [ticker, name, years of history, on-chain liquidity in USD or null], most liquid first. Pass search to filter by ticker or name. Use it to pick assets that fit the user's idea before calling draftStrategy; prefer liquid names with several years of history. Read-only.",
    { search: nullableStringSchema },
  );

  constructor(
    private readonly access: StrategyToolAccess,
    private readonly drafts: StrategyDraftService,
  ) {}

  availableFor(caller: DripCaller): boolean {
    return this.access.available(caller);
  }

  execute(input: ToolInput): Promise<AgentToolResult> {
    const search = optionalString(input, 'search')?.toLowerCase();
    const rows = this.drafts
      .assetUniverse()
      .filter(
        (e) =>
          !search ||
          e.ticker.toLowerCase().includes(search) ||
          e.name.toLowerCase().includes(search),
      )
      .sort(byLiquidity)
      .map((e) => [
        e.ticker,
        e.name,
        years(e),
        e.liquidityUsd === null ? null : Math.round(e.liquidityUsd),
      ]);
    return Promise.resolve({
      output: {
        columns: ['ticker', 'name', 'years', 'liquidityUsd'],
        count: rows.length,
        rows,
      },
    });
  }
}
