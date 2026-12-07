import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SessionRequest } from './current-session.decorator';
import { PrivyWalletAuth } from './privy-wallet-auth';
import { IS_PUBLIC_KEY, SESSION_ONLY_KEY } from './public.decorator';

/**
 * Authenticated by default: every Nest route needs a valid Privy session unless it
 * is marked `@Public()`. The verified caller goes on the request for
 * `@CurrentSession()`, so handlers never check the token again.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: PrivyWalletAuth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets))
      return true;
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const authorization = request.headers.authorization;
    request.session = this.reflector.getAllAndOverride<boolean>(
      SESSION_ONLY_KEY,
      targets,
    )
      ? await this.auth.verifyToken(authorization)
      : await this.auth.authenticate(authorization);
    return true;
  }
}
