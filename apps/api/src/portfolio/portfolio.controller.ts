import { Controller, Get, Param, Query } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import type {
  GetPortfolioActivityResponse,
  GetPortfolioCalendarDayResponse,
  GetPortfolioCalendarQuery,
  GetPortfolioCalendarResponse,
  GetPortfolioHistoryResponse,
  GetPortfolioResponse,
} from '../../types/api';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { Public } from '../auth/public.decorator';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import { PortfolioCalendarService } from './portfolio-calendar.service';
import { PortfolioService } from './portfolio.service';
import type { ChartRange } from '../../types/market';

class PortfolioHistoryQueryDto {
  /** Unknown ranges fall back to the service default, as before. */
  @IsOptional()
  @IsString()
  range?: ChartRange;
}

class PortfolioDayQueryDto implements Pick<
  GetPortfolioCalendarQuery,
  'timeZone'
> {
  @IsOptional()
  @IsString()
  timeZone?: string;
}

class PortfolioCalendarQueryDto
  extends PortfolioDayQueryDto
  implements GetPortfolioCalendarQuery
{
  /** Formats are checked by the calendar service, which owns the messages. */
  @IsOptional()
  @IsString()
  month?: string;

  @IsOptional()
  @IsString()
  start?: string;

  @IsOptional()
  @IsString()
  end?: string;
}

@Controller('portfolio')
export class PortfolioController {
  constructor(
    private readonly portfolio: PortfolioService,
    private readonly calendar: PortfolioCalendarService,
  ) {}

  // Public: balances mirror public on-chain state; the routes below hold Oren-only data.
  @Public()
  @Get(':wallet')
  getPortfolio(
    @Param('wallet', WalletAddressPipe) wallet: string,
  ): Promise<GetPortfolioResponse> {
    return this.portfolio.getPortfolio(wallet);
  }

  @Get(':wallet/history')
  getHistory(
    @CurrentSession() session: AuthSession,
    @Param('wallet', WalletAddressPipe) wallet: string,
    @Query() { range }: PortfolioHistoryQueryDto,
  ): Promise<GetPortfolioHistoryResponse> {
    session.requireWallet(wallet);
    return this.portfolio.getHistory(wallet, range);
  }

  @Get(':wallet/activity')
  getActivity(
    @CurrentSession() session: AuthSession,
    @Param('wallet', WalletAddressPipe) wallet: string,
  ): Promise<GetPortfolioActivityResponse> {
    session.requireWallet(wallet);
    return this.portfolio.getActivity(wallet);
  }

  @Get(':wallet/calendar')
  getCalendar(
    @CurrentSession() session: AuthSession,
    @Param('wallet', WalletAddressPipe) wallet: string,
    @Query() query: PortfolioCalendarQueryDto,
  ): Promise<GetPortfolioCalendarResponse> {
    session.requireWallet(wallet);
    return this.calendar.getCalendar(wallet, query);
  }

  @Get(':wallet/calendar/:date')
  getCalendarDay(
    @CurrentSession() session: AuthSession,
    @Param('wallet', WalletAddressPipe) wallet: string,
    @Param('date') date: string,
    @Query() query: PortfolioDayQueryDto,
  ): Promise<GetPortfolioCalendarDayResponse> {
    session.requireWallet(wallet);
    return this.calendar.getDay(wallet, date, query);
  }
}
