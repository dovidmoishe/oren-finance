import { Module } from '@nestjs/common';
import { ClientLimitGuard } from './client-limit.guard';
import { ClientLimitRepository } from './client-limit.repository';
import { ClientLimiter } from './client-limiter';
import { ClientIdentityPipe } from './request-client.decorator';

/**
 * The shared client limiter. Import it in any module that uses
 * `ClientLimiter`, `@ClientLimit()` or `@RequestClient()`.
 */
@Module({
  providers: [
    ClientLimitRepository,
    ClientLimiter,
    ClientLimitGuard,
    ClientIdentityPipe,
  ],
  exports: [
    ClientLimitRepository,
    ClientLimiter,
    ClientLimitGuard,
    ClientIdentityPipe,
  ],
})
export class ClientLimitModule {}
