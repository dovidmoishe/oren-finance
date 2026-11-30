import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  GoneException,
} from '@nestjs/common';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { DatabaseService } from '../database/database.provider';
import { ranking, WEEK, weekOf } from './ranking';

@Controller('rewards/weekly')
export class RewardsController {
  constructor(
    private readonly database: DatabaseService,
    private readonly auth: PrivyWalletAuth,
  ) {}

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  async mine(@Headers('authorization') authorization?: string) {
    if (process.env.WEEKLY_REWARDS_ENABLED !== 'true')
      return { enabled: false };
    const { userId } = await this.auth.requireAccountIdentity(authorization);
    const db = this.database.client;
    const week = weekOf();
    const [campaign] = await db<
      { mints: string[] }[]
    >`select mints from reward_weeks where starts_at=${week.toISOString()}`;
    const [current] = campaign
      ? await ranking(db, week, campaign.mints, userId)
      : [];
    const awards =
      await db`select id,ticker,deadline,case when paid_at is not null then 'paid'
      when claimed_at is not null and w.paused then 'paused' when claimed_at is not null then 'pending' when deadline<=now() then 'expired' else 'available' end status,
      case when paid_at is not null then signature end signature,
      case when paid_at is not null then trim_scale(raw_amount/power(10::numeric, decimals))::text end amount
      from reward_awards join reward_weeks w on w.starts_at=week where user_id=${userId} and (deadline>=now()-interval '12 weeks' or (claimed_at is not null and paid_at is null)) order by week desc`;
    return {
      enabled: !!campaign || !!awards.length,
      current: campaign
        ? {
            volume: current?.volume ?? '0',
            trades: current?.trades ?? 0,
            endsAt: new Date(+week + WEEK),
          }
        : null,
      awards,
    };
  }

  @Post(':id/claim')
  @Header('Cache-Control', 'private, no-store')
  async claim(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('authorization') authorization?: string,
  ) {
    if (process.env.WEEKLY_REWARDS_ENABLED !== 'true')
      throw new NotFoundException();
    const { userId } = await this.auth.requireAccountIdentity(authorization);
    const db = this.database.client;
    const [award] = await db<
      { wallet: string; claimed_at: Date | null }[]
    >`select wallet,claimed_at from reward_awards where id=${id} and user_id=${userId}`;
    if (!award) throw new NotFoundException();
    if (!award.claimed_at) {
      const verified = await this.auth.requireWallet(
        authorization,
        award.wallet,
      );
      if (verified !== userId) throw new BadRequestException('Account changed');
    }
    const [claim] =
      await db`update reward_awards set claimed_at=coalesce(claimed_at,now())
       where id=${id} and user_id=${userId} and (claimed_at is not null or deadline>now())
       returning id, case when paid_at is null then 'pending' else 'paid' end status`;
    if (!claim) throw new GoneException('Claim period has ended');
    return claim;
  }
}
