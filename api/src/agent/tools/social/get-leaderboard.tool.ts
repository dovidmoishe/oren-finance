import { Injectable } from '@nestjs/common';
import type { SocialTimeframe } from '../../../../types/social';
import { SocialService } from '../../../social/social.service';
import {
  nullableNumberSchema,
  socialTimeframeSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { optionalNumber, optionalString } from '../tool-input';

@Injectable()
export class GetLeaderboardTool implements AgentTool {
  readonly name = 'getLeaderboard';
  readonly activity = {
    running: 'Checking the leaderboard',
    done: 'Checked the leaderboard',
  };
  readonly definition = tool(
    this.name,
    'Get the opt-in public social trading leaderboard ranked by observed portfolio P&L.',
    {
      timeframe: socialTimeframeSchema,
      limit: nullableNumberSchema,
    },
  );

  constructor(private readonly social: SocialService) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const leaderboard = await this.social.getLeaderboard({
      // SocialService normalizes any unknown timeframe to its default.
      timeframe: optionalString(input, 'timeframe') as
        SocialTimeframe | undefined,
      limit: optionalNumber(input, 'limit'),
    });
    return { output: leaderboard };
  }
}
