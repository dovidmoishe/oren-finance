import { Injectable } from '@nestjs/common';
import type { SocialTimeframe } from '../../../../types/social';
import { SocialService } from '../../../social/social.service';
import {
  socialTimeframeSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { optionalString, required } from '../tool-input';

@Injectable()
export class GetTraderProfileTool implements AgentTool {
  readonly name = 'getTraderProfile';
  readonly activity = {
    running: 'Opening the trader profile',
    done: 'Opened the trader profile',
  };
  readonly definition = tool(
    this.name,
    'Get a public trader profile, observed portfolio, chart history, and activity.',
    {
      slug: stringSchema,
      timeframe: socialTimeframeSchema,
    },
  );

  constructor(private readonly social: SocialService) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const trader = await this.social.getTraderDetail(
      required(input, 'slug'),
      // SocialService normalizes any unknown timeframe to its default.
      optionalString(input, 'timeframe') as SocialTimeframe | undefined,
    );
    return { output: trader };
  }
}
