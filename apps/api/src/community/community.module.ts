import { Module } from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { CommunityController } from './community.controller';
import { COUNT_ACCOUNTS, CommunityService } from './community.service';
import { privyAccountCounter } from './privy-account-counter';

@Module({
  controllers: [CommunityController],
  providers: [
    {
      provide: COUNT_ACCOUNTS,
      inject: [APP_ENV],
      useFactory: (env: AppEnv) =>
        privyAccountCounter(env.PRIVY_APP_ID, env.PRIVY_APP_SECRET) ?? null,
    },
    CommunityService,
  ],
})
export class CommunityModule {}
