import { Injectable } from '@nestjs/common';
import { SocialService } from '../../../social/social.service';
import {
  numberSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { connectedWallet, required, requiredNumber } from '../tool-input';

@Injectable()
export class PrepareCopyPortfolioTool implements AgentTool {
  readonly name = 'prepareCopyPortfolio';
  readonly activity = {
    running: 'Preparing the copy',
    done: 'Prepared the copy',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Create a proposal-only basket that copies a public trader portfolio using a chosen USDC amount.',
    {
      sourceSlug: stringSchema,
      amountUsd: numberSchema,
    },
  );

  constructor(private readonly social: SocialService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const proposal = await this.social.prepareCopyPortfolio({
      sourceSlug: required(input, 'sourceSlug'),
      wallet: connectedWallet(context),
      amountUsd: requiredNumber(input, 'amountUsd'),
    });
    return {
      output: proposal,
      artifact: { type: 'copy_portfolio_proposal', data: proposal },
    };
  }
}
