import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SessionRequest } from './current-session.decorator';
import { PrivyWalletAuth } from './privy-wallet-auth';
import {
  IS_PUBLIC_KEY,
  OPTIONAL_SESSION_KEY,
  SESSION_ONLY_KEY,
} from './public.decorator';

/**
 * Authenticated by default: every Nest route needs a valid Privy session unless it
 * is marked `@Public()`. The verified caller goes on the request for
 * `@CurrentSession()`, so handlers never check the token again. A public route
 * marked `@OptionalSession()` gets the caller when a valid token came with it.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  private readonly logger = new Logger(SessionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly auth: PrivyWalletAuth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<SessionRequest>();
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      if (
        this.reflector.getAllAndOverride<boolean>(OPTIONAL_SESSION_KEY, targets)
      )
        request.session = await this.optionalSession(
          request.headers.authorization,
        );
      return true;
    }
    const authorization = request.headers.authorization;
    request.session = this.reflector.getAllAndOverride<boolean>(
      SESSION_ONLY_KEY,
      targets,
    )
      ? await this.auth.verifyToken(authorization)
      : await this.auth.authenticate(authorization);
    return true;
  }

  /** The verified caller, or undefined (anonymous) when there is no valid token. */
  private async optionalSession(authorization: string | undefined) {
    if (!authorization?.trim()) return undefined;
    try {
      return await this.auth.verifyToken(authorization);
    } catch (error) {
      // A missing, bad or expired token is an anonymous caller, by design.
      if (error instanceof UnauthorizedException) return undefined;
      // Auth not configured or Privy failing is an outage, not the caller's
      // mistake: the request still goes ahead anonymously, and it is logged.
      this.logger.warn({
        msg: 'Optional session check failed; treating caller as anonymous',
        error: error instanceof Error ? error.name : 'unknown',
      });
      return undefined;
    }
  }
}
