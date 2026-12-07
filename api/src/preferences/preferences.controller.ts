import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Put,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { DRIZZLE } from '../config/constants';
import type { Database } from '../database/database.provider';
import { userPreferences } from '../database/schema';
import { nextBrief } from '../notifications/schedule';
import { parsePreferences } from './preferences';
import { interestIds } from '../../types/sectors';

const fields = {
  sectors: userPreferences.sectors,
  morningBrief: userPreferences.morningBrief,
  breakingNews: userPreferences.breakingNews,
  briefTime: userPreferences.briefTime,
  timeZone: userPreferences.timeZone,
  tradeReceipts: userPreferences.tradeReceipts,
};

@Controller('me/preferences')
export class PreferencesController {
  constructor(
    private readonly auth: PrivyWalletAuth,
    @Inject(DRIZZLE) private readonly db: Database,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async get(@Headers('authorization') authorization?: string) {
    const { userId, emailVerified } =
      await this.auth.requireAccountIdentity(authorization);
    const [preferences] = await this.db
      .select(fields)
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId));
    return {
      preferences: preferences ?? null,
      emailEligible: emailVerified,
      supportedInterests: interestIds,
    };
  }

  @Put()
  @Header('Cache-Control', 'private, no-store')
  async put(
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    const { userId, emailVerified, solanaWallets } =
      await this.auth.requireAccountIdentity(authorization);
    const preferences = parsePreferences(body);
    if (
      !emailVerified &&
      (preferences.morningBrief ||
        preferences.breakingNews ||
        preferences.tradeReceipts)
    ) {
      throw new BadRequestException('A verified email is required for updates');
    }
    const due = preferences.morningBrief
      ? nextBrief(new Date(), preferences.briefTime, preferences.timeZone)
      : null;
    const [saved] = await this.db
      .insert(userPreferences)
      .values({
        userId,
        ...preferences,
        briefDueAt: due,
        receiptWallets: solanaWallets,
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          ...preferences,
          receiptWallets: solanaWallets,
          briefDueAt: sql`case when ${userPreferences.morningBrief} is distinct from excluded.morning_brief
            or ${userPreferences.briefTime} is distinct from excluded.brief_time
            or ${userPreferences.timeZone} is distinct from excluded.time_zone
            then excluded.brief_due_at else ${userPreferences.briefDueAt} end`,
        },
      })
      .returning(fields);
    return {
      preferences: saved,
      emailEligible: emailVerified,
      supportedInterests: interestIds,
    };
  }
}
