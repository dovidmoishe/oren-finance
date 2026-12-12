import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'auth:public';
export const SESSION_ONLY_KEY = 'auth:session-only';
export const OPTIONAL_SESSION_KEY = 'auth:optional-session';

/**
 * Opts a route or controller out of the global `SessionGuard`. Every use needs a
 * comment saying why the route is safe without a session (public data, its own
 * signature or admin check, a signed token in the URL).
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Verifies the access token but skips loading the Privy user. For hot routes that
 * need only the user id; handlers read it with `@CurrentUserId()`.
 */
export const SessionOnly = () => SetMetadata(SESSION_ONLY_KEY, true);

/**
 * On a `@Public()` route, verifies a bearer token when the request carries one (the
 * token only, without loading the user) and leaves the caller anonymous otherwise:
 * a missing, invalid or expired token never fails the request. Handlers read the
 * verified id with `@OptionalUserId()`.
 */
export const OptionalSession = () => SetMetadata(OPTIONAL_SESSION_KEY, true);
