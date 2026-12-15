import { AuthSession, type PrivyUser } from './auth-session';
import { IS_PUBLIC_KEY } from './public.decorator';

/** Test-only: a verified session with the given linked wallets and email. */
export function fakeSession(
  options: {
    userId?: string;
    wallets?: string[];
    email?: string;
    emailVerified?: boolean;
    token?: string;
  } = {},
): AuthSession {
  const linked: unknown[] = (options.wallets ?? []).map((address) => ({
    type: 'wallet',
    chain_type: 'solana',
    address,
  }));
  if (options.email)
    linked.push({
      type: 'email',
      address: options.email,
      verified_at: options.emailVerified === false ? 0 : 1,
    });
  // Only `linked_accounts` is read from the Privy user; the rest is irrelevant here.
  const user = { linked_accounts: linked } as unknown as PrivyUser;
  return new AuthSession(
    options.userId ?? 'did:privy:test',
    options.token ?? 'token',
    user,
  );
}

/** Test-only: whether a controller method is marked `@Public()`. */
export function isPublicRoute(controller: object, method: string): boolean {
  const handler: unknown = Reflect.get(controller, method);
  return (
    typeof handler === 'function' &&
    Reflect.getMetadata(IS_PUBLIC_KEY, handler) === true
  );
}
