import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import type { AuthSession } from '../auth/auth-session';
import {
  CurrentSession,
  CurrentUserId,
} from '../auth/current-session.decorator';
import { SessionOnly } from '../auth/public.decorator';
import {
  RewardsService,
  type ClaimResult,
  type WeeklyRewardsSummary,
} from './rewards.service';

@Controller('rewards/weekly')
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  /** Polled by the Portfolio card; needs only the user id. */
  @SessionOnly()
  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentUserId() userId: string): Promise<WeeklyRewardsSummary> {
    return this.rewards.summary(userId);
  }

  @Post(':id/claim')
  @Header('Cache-Control', 'private, no-store')
  claim(
    @CurrentSession() session: AuthSession,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ClaimResult> {
    return this.rewards.claim(session, id);
  }
}
