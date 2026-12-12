import { Injectable } from '@nestjs/common';
import { PortfolioService } from '../../../portfolio/portfolio.service';
import {
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
} from '../agent-tool';
import { connectedWallet } from '../tool-input';

@Injectable()
export class GetPortfolioTool implements AgentTool {
  readonly name = 'getPortfolio';
  readonly activity = {
    running: 'Reading your portfolio',
    done: 'Read your portfolio',
  };
  readonly definition = tool(
    this.name,
    'Get the latest portfolio for the connected wallet. Use the attached snapshot for conversational advice; call this before trade sizing or quotes when balances may have changed.',
    {},
  );

  constructor(private readonly portfolio: PortfolioService) {}

  async execute(
    _input: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const portfolio = await this.portfolio.getPortfolio(
      connectedWallet(context),
    );
    return {
      output: portfolio,
      artifact: { type: 'portfolio', data: portfolio },
    };
  }
}
