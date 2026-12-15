import { BadRequestException, Injectable } from '@nestjs/common';
import type { LimitZoneBasis } from '../../../../types/analysis';
import { ExecutionService } from '../../../execution/execution.service';
import { IntelligenceService } from '../../../intelligence/intelligence.service';
import {
  nullableNumberSchema,
  nullableStringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { AgentStockResolver } from '../stock-resolver';
import { optionalNumber, optionalString, required } from '../tool-input';

@Injectable()
export class ProposeLimitOrderTool implements AgentTool {
  readonly name = 'proposeLimitOrder';
  readonly activity = {
    running: 'Drafting the limit order',
    done: 'Drafted the limit order',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Propose a Jupiter Trigger V1 limit order at a USD price. If limitPriceUsd is omitted, uses the deterministic TA limit zone from analyzeStock. Returns a reviewable proposal — never prepares or signs.',
    {
      side: { type: 'string', enum: ['buy', 'sell'] },
      ticker: nullableStringSchema,
      assetId: nullableStringSchema,
      amountUsd: nullableNumberSchema,
      amount: nullableNumberSchema,
      limitPriceUsd: nullableNumberSchema,
      preferredMint: nullableStringSchema,
      expiredAt: nullableNumberSchema,
      slippageBps: nullableNumberSchema,
    },
  );

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly intelligence: IntelligenceService,
    private readonly execution: ExecutionService,
  ) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    let limitPriceUsd = optionalNumber(input, 'limitPriceUsd');
    let basis: LimitZoneBasis | undefined;
    // The schema limits side to buy or sell; ExecutionService rejects others.
    const side = required(input, 'side') as 'buy' | 'sell';
    const ticker = optionalString(input, 'ticker') ?? '';
    const assetId = optionalString(input, 'assetId');

    if (limitPriceUsd === undefined) {
      const stockKey = assetId || ticker;
      if (!stockKey) {
        throw new BadRequestException('ticker or assetId is required');
      }
      const stock = await this.stocks.resolve(stockKey);
      const analysis = await this.intelligence.getAnalysis(stock.id);
      const zone = analysis.technicalBrief?.limitZones?.find(
        (item) => item.side === side,
      );
      if (!zone) {
        throw new BadRequestException(
          `No deterministic ${side} limit zone available for ${stock.ticker}. Provide limitPriceUsd explicitly.`,
        );
      }
      limitPriceUsd = zone.preferredUsd;
      basis = zone.basis;
    }

    const proposal = await this.execution.proposeLimitOrder({
      side,
      ticker,
      assetId,
      amountUsd: optionalNumber(input, 'amountUsd'),
      amount: optionalNumber(input, 'amount'),
      limitPriceUsd,
      preferredMint: optionalString(input, 'preferredMint'),
      expiredAt: optionalNumber(input, 'expiredAt'),
      slippageBps: optionalNumber(input, 'slippageBps'),
      wallet: context.walletAddress,
      basis,
    });
    return {
      output: proposal,
      artifact: { type: 'limit_order', data: proposal },
    };
  }
}
