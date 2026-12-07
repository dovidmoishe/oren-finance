import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Query,
} from '@nestjs/common';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { Public } from '../auth/public.decorator';
import { NewsFeedService } from './news-feed.service';

@Controller('news')
export class NewsFeedController {
  constructor(private readonly feed: NewsFeedService) {}

  // Public market data: trending news, no user data.
  @Public()
  @Get('trending')
  @Header('Cache-Control', 'public, max-age=30')
  trending() {
    return this.feed.getTrending();
  }

  @Get('for-you')
  @Header('Cache-Control', 'private, no-store')
  async forYou(
    @CurrentSession() session: AuthSession,
    @Query('walletAddress') wallet: string,
  ) {
    if (typeof wallet !== 'string' || !wallet.trim() || wallet.length > 64)
      throw new BadRequestException('walletAddress is required');
    const identity = session.research(wallet.trim());
    return this.feed.getForYou(identity.userId, identity.walletAddress);
  }
}
