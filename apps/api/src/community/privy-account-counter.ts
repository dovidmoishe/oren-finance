import { PrivyClient } from '@privy-io/node';
import type { CountAccounts } from './community.service';

/** Pages through Privy's user list. Kept apart so tests of the service never load the SDK. */
export function privyAccountCounter(
  appId?: string,
  appSecret?: string,
): CountAccounts | undefined {
  if (!appId || !appSecret) return undefined;
  const client = new PrivyClient({ appId, appSecret });
  return async (max) => {
    let count = 0;
    for await (const user of client.users().list({ limit: 100 })) {
      void user;
      if (++count >= max) break;
    }
    return count;
  };
}
