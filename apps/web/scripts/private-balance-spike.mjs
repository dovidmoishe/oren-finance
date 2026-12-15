// Private balance spike: runs the Gloam Solana SDK end to end from Node with a
// throwaway keypair, and logs every endpoint and JSON-RPC method it calls so
// the API forwarder's allowlist can be written from real traffic.
//
//   node scripts/private-balance-spike.mjs                 open, register, read balance
//   node scripts/private-balance-spike.mjs --add 1         also add 1 USDC (needs USDC and SOL)
//   node scripts/private-balance-spike.mjs --cash-out 1    also cash out 1 USDC to the main wallet
//
// SPIKE_KEYPAIR points at a Solana CLI keypair file (default: ../.proof/private-balance-spike.json).
// SPIKE_BASE_URL overrides Gloam's endpoints (default: https://www.gloam.trade).
// SPIKE_BEARER adds an Authorization header, for running through the Oren API's
// forwarder (SPIKE_BASE_URL = the API origin, SPIKE_BEARER = a Privy access token).
// This moves real funds on mainnet. Use a throwaway key with small amounts.
import { readFileSync } from 'node:fs';
import {
  addToSolanaPrivate,
  cashOutSolana,
  closeSolanaAccount,
  isSolanaAccountRegistered,
  openSolanaAccount,
  registerSolanaAccount,
  solanaBalances,
  solanaErrorMessage,
  solanaKeypairWallet,
  solanaRelayStatus,
} from '@gloamtrade/sdk/solana';

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const usdc = (text) => {
  if (!/^\d+(\.\d{1,6})?$/.test(text ?? '')) throw new Error(`Not a USDC amount: ${text}`);
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
};
const addAmount = flag('--add') === undefined ? undefined : usdc(flag('--add'));
const cashOutAmount = flag('--cash-out') === undefined ? undefined : usdc(flag('--cash-out'));

const baseUrl = process.env.SPIKE_BASE_URL;
const keypairPath = process.env.SPIKE_KEYPAIR ?? new URL('../../.proof/private-balance-spike.json', import.meta.url);

/** Every call the SDK makes, counted by endpoint and JSON-RPC method. */
const traffic = new Map();
const note = (key) => traffic.set(key, (traffic.get(key) ?? 0) + 1);
async function loggingFetch(input, init) {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  const method = init?.method ?? 'GET';
  let detail = '';
  if (typeof init?.body === 'string') {
    try {
      const body = JSON.parse(init.body);
      const calls = Array.isArray(body) ? body : [body];
      detail = calls.map((call) => call?.method).filter(Boolean).join(',');
    } catch {
      detail = '';
    }
  } else if (init?.body) {
    detail = '(binary body)';
  }
  note(`${method} ${url.pathname}${detail ? ` ${detail}` : ''}`);
  // The session token goes to our own API only. The SDK also fetches the
  // enclave policy from a Helius host, which must never see it.
  if (!process.env.SPIKE_BEARER || !baseUrl || url.origin !== new URL(baseUrl).origin) return fetch(input, init);
  const headers = new Headers(init?.headers);
  headers.set('authorization', `Bearer ${process.env.SPIKE_BEARER}`);
  return fetch(input, { ...init, headers });
}

const options = { fetch: loggingFetch, ...(baseUrl ? { baseUrl } : {}) };
const step = (label, value) => console.log(`${label.padEnd(22)} ${value}`);

const wallet = await solanaKeypairWallet(readFileSync(keypairPath, 'utf8'));
step('main wallet', wallet.address);

const relay = await solanaRelayStatus(options);
step('relay', `on=${relay.on} funded=${relay.funded} payer=${relay.relayer}`);

let account;
try {
  account = await openSolanaAccount({ wallet, ...options });
  step('private account', account.address);

  const again = await openSolanaAccount({ wallet, ...options });
  step('reopens the same', again.address === account.address);
  closeSolanaAccount(again);

  if (await isSolanaAccountRegistered(account)) {
    step('registered', 'already');
  } else {
    const registration = await registerSolanaAccount(account);
    step('registered', registration.signature ?? 'already');
  }

  const format = (balances) => Object.entries(balances).map(([id, amount]) => `${id}=${amount}`).join(' ');
  step('balances', format(await solanaBalances(account)));

  if (addAmount !== undefined) {
    const added = await addToSolanaPrivate(account, { asset: 'usdc', amount: addAmount });
    step('add', `${added.state} ${added.signature}`);
    step('balances', format(await solanaBalances(account)));
  }

  if (cashOutAmount !== undefined) {
    const out = await cashOutSolana(account, { to: wallet.address, asset: 'usdc', amount: cashOutAmount });
    step('cash out', `${out.state} ${out.signature}`);
    step('balances', format(await solanaBalances(account)));
  }
} catch (error) {
  console.error('FAILED:', solanaErrorMessage(error));
  if (error?.code || error?.status) console.error('  code:', error.code, 'status:', error.status, 'maybeSent:', error.maybeSent);
  process.exitCode = 1;
} finally {
  if (account) closeSolanaAccount(account);
}

console.log('\nCalls made:');
for (const [key, count] of [...traffic].sort()) console.log(`  ${String(count).padStart(3)}  ${key}`);
