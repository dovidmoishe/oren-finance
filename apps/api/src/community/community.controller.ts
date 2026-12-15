import { Controller, Get, Header } from '@nestjs/common';
import { CommunityService } from './community.service';
import { Public } from '../auth/public.decorator';

// Public: a rounded trader count for the landing page.
@Public()
@Controller('community')
export class CommunityController {
  constructor(private readonly community: CommunityService) {}

  /** Public, rounded down, and null until there are enough accounts to show. */
  @Get()
  @Header('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600')
  async stats() {
    return { traders: await this.community.traders() };
  }
}
