import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { tooManyRequests } from '../common/rate-limit';
import type { ClientRequest } from './client-identity';
import type { ClientLimitAction } from './client-limit.policies';
import { ClientLimiter, type ClientLimitTicket } from './client-limiter';

/** Metadata key `@ClientLimit()` sets. */
export const CLIENT_LIMIT_ACTION = 'oren:client-limit-action';

/** Where the guard leaves the request's ticket, and marks it charged. */
export const CLIENT_LIMIT_TICKET = Symbol('client-limit-ticket');

export interface ClientLimitedRequest extends ClientRequest {
  [CLIENT_LIMIT_TICKET]?: ClientLimitTicket;
}

/** Guard behind `@ClientLimit()`. Charges once per request, even if applied twice. */
@Injectable()
export class ClientLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: ClientLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.getAllAndOverride<
      ClientLimitAction | undefined
    >(CLIENT_LIMIT_ACTION, [context.getHandler(), context.getClass()]);
    if (!action) return true;
    const http = context.switchToHttp();
    const request = http.getRequest<ClientLimitedRequest>();
    if (request[CLIENT_LIMIT_TICKET]) return true;
    const result = await this.limiter.take(
      action,
      this.limiter.identify(request),
    );
    if (!result.ok)
      throw tooManyRequests(
        result.retryAfterSeconds,
        http.getResponse<{ setHeader?: (n: string, v: string) => void }>(),
      );
    request[CLIENT_LIMIT_TICKET] = result.ticket;
    return true;
  }
}
