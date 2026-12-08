import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import { originHosts } from './growth-breakdowns';
import { ROUTE_PATTERNS } from './growth-page-paths';
import { CHANNELS, pageBreakdown, type PageQuery } from './growth-pages';
import { assertPublicReport } from './growth-privacy';
import { assertTimezone } from './growth-time';
import { GrowthRepository } from './growth.repository';

const PAGE_LIMIT = 100;

/** Top pages and landing pages from the daily rollup. Counts per path only. */
@Injectable()
export class GrowthPagesService {
  constructor(
    private readonly repository: GrowthRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async pages(
    from: string,
    to: string,
    timezoneValue: string | undefined,
    query: PageQuery,
  ) {
    const timezone = assertTimezone(timezoneValue);
    const metrics = await this.repository.dailyMetrics(from, to, timezone);
    const result = pageBreakdown(metrics, {
      ...query,
      limit: PAGE_LIMIT,
      ownHosts: originHosts(this.env.CORS_ORIGIN),
    });
    const report = {
      timezone,
      ...query,
      channelOptions: CHANNELS,
      routes: ROUTE_PATTERNS.map((route) => route.pattern),
      ...result,
    };
    assertPublicReport(report);
    return report;
  }
}
