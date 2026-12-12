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
export class GetPortfolioActivityTool implements AgentTool {
  readonly name = 'getPortfolioActivity';
  readonly activity = {
    running: 'Reading your activity',
    done: 'Read your activity',
  };
  readonly definition = tool(
    this.name,
    'Get Oren and wallet activity for a wallet.',
    {},
  );

  constructor(private readonly portfolio: PortfolioService) {}

  async execute(
    _input: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    return {
      output: await this.portfolio.getActivity(connectedWallet(context)),
    };
  }
}
