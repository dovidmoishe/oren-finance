import { currentAccount, privy } from './privy-service'

/**
 * Owner-only API routes take the Privy access token as a bearer token; the API checks
 * that the wallet in the request is linked to that Privy user. Privy refreshes the token
 * itself, so ask for it on every request instead of caching it.
 */
export async function sessionAuthorization(): Promise<Record<string, string>> {
  if (!currentAccount()) return {}
  const token = await privy()
    .getAccessToken()
    .catch(() => null)
  return token ? { Authorization: `Bearer ${token}` } : {}
}
