import {
  createParamDecorator,
  ExecutionContext,
  InternalServerErrorException,
} from '@nestjs/common';
import { AuthSession, type SessionClaims } from './auth-session';

/** Where `SessionGuard` leaves the verified caller on the request. */
export interface SessionRequest {
  headers: { authorization?: string };
  session?: SessionClaims;
}

function claimsFrom(context: ExecutionContext): SessionClaims {
  const session = context.switchToHttp().getRequest<SessionRequest>().session;
  // Reaching a handler without a session means the route is `@Public()` but reads
  // the caller anyway: a wiring bug, not a client error.
  if (!session)
    throw new InternalServerErrorException('Route has no verified session');
  return session;
}

/** The caller `SessionGuard` verified, with their Privy user loaded. */
export const CurrentSession = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthSession => {
    const session = claimsFrom(context);
    if (!(session instanceof AuthSession))
      throw new InternalServerErrorException(
        'Route is @SessionOnly(); use @CurrentUserId()',
      );
    return session;
  },
);

/** The verified Privy user id. Works on `@SessionOnly()` routes too. */
export const CurrentUserId = createParamDecorator(
  (_: unknown, context: ExecutionContext): string => claimsFrom(context).userId,
);

/**
 * The verified Privy user id on an `@OptionalSession()` route, or undefined for an
 * anonymous caller. Never read from the request body.
 */
export const OptionalUserId = createParamDecorator(
  (_: unknown, context: ExecutionContext): string | undefined =>
    context.switchToHttp().getRequest<SessionRequest>().session?.userId,
);
