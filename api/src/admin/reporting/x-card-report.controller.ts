import {
  Controller,
  Get,
  Header,
  Inject,
  Query,
  UseGuards,
} from '@nestjs/common';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import { XCreditMonitor } from '../../x-card/x-card.credits';
import { XCardBasketRepository } from '../../x-card/x-card-basket.repository';
import { XCardReportRepository } from '../../x-card/x-card-report.repository';
import { Public } from '../../auth/public.decorator';
import { ReportingAuthGuard } from './reporting-auth.guard';

/** X card campaign numbers for the admin dashboard and marketing bot. */
// Public to the user session guard: ReportingAuthGuard checks the admin session
// or machine report credential instead.
@Public()
@Controller('admin/reports/x-cards')
@UseGuards(ReportingAuthGuard)
export class XCardReportController {
  constructor(
    private readonly cards: XCardReportRepository,
    private readonly credits: XCreditMonitor,
    private readonly baskets: XCardBasketRepository,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async report(@Query('days') days?: string) {
    const span = Math.min(
      365,
      Math.max(1, Number.parseInt(days ?? '', 10) || 30),
    );
    const since = new Date(Date.now() - span * 24 * 60 * 60_000);
    const [cards, spent, baskets] = await Promise.all([
      this.cards.report(since),
      this.credits.spent(),
      this.baskets.report(since),
    ]);
    return {
      days: span,
      ...cards,
      baskets,
      xCredits: {
        spentUsd: Math.round(spent * 100) / 100,
        loadedUsd: this.env.X_CARD_CREDITS_USD || null,
      },
    };
  }
}
