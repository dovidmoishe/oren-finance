import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { CLIENT_LIMIT_ACTION, ClientLimitGuard } from './client-limit.guard';
import type { ClientLimitAction } from './client-limit.policies';

/**
 * Charges every request to this route (or controller) one unit of `action`
 * before the handler runs; over the limit answers 429 with Retry-After. For
 * work that only costs sometimes, call `ClientLimiter.take/release` instead.
 * The module must import `ClientLimitModule`.
 */
export const ClientLimit = (
  action: ClientLimitAction,
): MethodDecorator & ClassDecorator =>
  applyDecorators(
    SetMetadata(CLIENT_LIMIT_ACTION, action),
    UseGuards(ClientLimitGuard),
  );
