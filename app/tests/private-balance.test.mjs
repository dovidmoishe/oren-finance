import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { solanaAccountMessage } from '@gloamtrade/sdk/solana';
import {
  PRIVATE_ACCOUNT_MESSAGE,
  privateAccountLinkMessage,
} from '../services/private-balance/protocol.ts';

const require = createRequire(import.meta.url);

/** Runs one app module with its imports swapped for the given stand-ins. */
function load(path, stubs = {}, globals = {}) {
  const exports = {};
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: (id) => {
      if (id in stubs) return stubs[id];
      if (id.startsWith('.') || id.startsWith('@/')) throw new Error(`unexpected import ${id}`);
      return require(id);
    },
    BigInt, Error, Map, Promise, Set, Uint8Array, URL, clearTimeout, setTimeout, performance,
    console: { ...console, info: () => {} },
    ...globals,
  });
  return exports;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

// ------------------------------------------------------------------ fixed texts

test('the text the wallet signs is byte for byte the Gloam SDK account message', () => {
  assert.equal(PRIVATE_ACCOUNT_MESSAGE, new TextDecoder().decode(solanaAccountMessage(0)));
});

test('the link statement matches the format the API verifies', () => {
  // The API rebuilds this string from its parsed fields and compares exactly,
  // so the field order and the two-minute window are part of the contract.
  assert.equal(
    privateAccountLinkMessage({ appId: 'app', userId: 'did:privy:u', wallet: 'W', privateAddress: 'P', issuedAt: 1_000 }),
    'Oren private account link\n{"version":1,"appId":"app","userId":"did:privy:u","wallet":"W","privateAddress":"P","accountIndex":0,"issuedAt":1000,"validUntil":121000}',
  );
});

// ------------------------------------------------------------------ amounts

test('USDC amounts convert to base units and back without rounding', () => {
  const { usdcToAtomic, atomicToUsdc } = load('../services/private-balance/private-add-service.ts', {
    '../api-client': {},
    '../approval-service': {},
  });
  assert.equal(usdcToAtomic('1'), 1_000_000n);
  assert.equal(usdcToAtomic(' 0.000001 '), 1n);
  assert.equal(usdcToAtomic('12.5'), 12_500_000n);
  for (const bad of ['', '0', '0.0', '-1', '1e3', '1.0000001', '1,5', '01', 'abc']) assert.equal(usdcToAtomic(bad), undefined, bad);
  assert.equal(atomicToUsdc('1000000'), '1');
  assert.equal(atomicToUsdc(1n), '0.000001');
  assert.equal(atomicToUsdc('12500000'), '12.5');
  assert.equal(atomicToUsdc('0'), '0');
});

// ------------------------------------------------------------------ the page's handle on the worker

function fakeWorker() {
  const worker = { posted: [], terminated: false, onmessage: null, onerror: null };
  worker.postMessage = (message, transfer = []) => {
    // A real worker detaches transferred buffers; copy first, as the worker would receive it.
    const received = message.request?.signature ? { ...message, request: { ...message.request, signature: Uint8Array.from(message.request.signature) } } : message;
    worker.posted.push({ message: received, transfer });
  };
  worker.terminate = () => { worker.terminated = true; };
  worker.answer = (data) => worker.onmessage({ data });
  return worker;
}

function vaultClient(getToken = async () => 'token') {
  const worker = fakeWorker();
  const loaded = load('../services/private-balance/vault-client.ts', {
    '../api-client': { buildApiUrl: () => new URL('https://api.oren.test/api/') },
    './start-worker': { startPrivateBalanceWorker: () => worker },
    './debug': { privateBalanceDebug: () => false },
  });
  return { worker, module: loaded, client: new loaded.PrivateVaultClient(getToken) };
}

test('opening hands the signature to the worker and wipes the page copy', async () => {
  const { worker, client } = vaultClient();
  const signature = Uint8Array.from({ length: 64 }, (_, index) => index + 1);
  const opening = client.open(signature, 'wallet-1');
  assert.ok(signature.every((byte) => byte === 0), 'the caller copy is zeroed');
  const { message, transfer } = worker.posted[0];
  assert.equal(message.request.type, 'open');
  assert.equal(message.request.wallet, 'wallet-1');
  assert.equal(message.request.baseUrl, 'https://api.oren.test', 'the SDK adds /api/solana itself');
  assert.equal(message.request.signature[0], 1);
  assert.equal(transfer.length, 1, 'the bytes are transferred, not copied');
  worker.answer({ id: message.id, ok: true, result: { address: 'private-1' } });
  assert.equal((await opening).address, 'private-1');
});

test('answers are matched to their requests and failures carry maybeSent', async () => {
  const { worker, client, module } = vaultClient();
  const balances = client.request({ type: 'balances' });
  const cashOut = client.request({ type: 'cashOut', amountAtomic: '5' });
  const [first, second] = worker.posted.map((entry) => entry.message.id);
  worker.answer({ id: second, ok: false, error: { message: 'relay refused', maybeSent: true } });
  worker.answer({ id: first, ok: true, result: { usdc: '7' } });
  assert.equal((await balances).usdc, '7');
  await assert.rejects(cashOut, (error) => error instanceof module.PrivateVaultError && error.maybeSent === true && /relay refused/.test(error.message));
});

test('the worker gets a session token only by asking, and none after it is closed', async () => {
  let asked = 0;
  const { worker, client } = vaultClient(async () => { asked++; return 'fresh-token'; });
  worker.answer({ needToken: 4 });
  await tick();
  assert.equal(asked, 1);
  assert.equal(JSON.stringify(worker.posted.at(-1).message), JSON.stringify({ tokenFor: 4, token: 'fresh-token' }));
  client.terminate();
  const before = worker.posted.length;
  worker.answer({ needToken: 5 });
  await tick();
  assert.equal(worker.posted.length, before);
});

test('locking ends the worker and fails anything still waiting', async () => {
  const { worker, client } = vaultClient();
  const waiting = client.request({ type: 'balances' });
  client.terminate();
  assert.equal(worker.terminated, true);
  await assert.rejects(waiting, /locked/);
  await assert.rejects(client.request({ type: 'balances' }), /locked/);
});

// ------------------------------------------------------------------ the store

function store({ status, address = 'private-1', linkFails = false, openGate, txState = 'landed', workerFails = false } = {}) {
  const calls = [];
  const clients = [];
  const marks = [];
  class PrivateVaultClient {
    constructor() { if (workerFails) throw new Error('workers blocked'); this.terminated = false; clients.push(this); }
    async open(signature, wallet) { calls.push(['open', wallet, signature.length]); if (openGate) await openGate; return { address }; }
    async request(request) {
      calls.push([request.type]);
      if (request.type === 'linkProof') return { message: 'm', signature: 's' };
      if (request.type === 'balances') return { usdc: '2500000' };
      if (request.type === 'cashOut') return { state: 'pending', signature: 'sig', blockhash: 'hash' };
      if (request.type === 'txStatus') return { state: txState };
      return { registered: true };
    }
    terminate() { this.terminated = true; }
  }
  const service = {
    getPrivateBalanceStatus: async () => status ?? { enabled: true, network: 'mainnet', appId: 'app', userId: 'user', privateAddress: null },
    linkPrivateAccount: async (wallet, proof) => { calls.push(['link', wallet, proof.message]); if (linkFails) throw new Error('link refused'); return { privateAddress: address }; },
  };
  const loaded = load('../store/private-balance-store.ts', {
    zustand: require('zustand'),
    '@/services/private-balance/private-balance-service': service,
    '@/services/private-balance/vault-client': { PrivateVaultClient, PrivateVaultError: class extends Error {} },
    '@/services/private-balance/snapshot-store': { markSnapshotsSaved: () => { marks.push(true); } },
    '@/services/private-balance/debug': { privateBalanceDebug: () => false },
  });
  const unlock = () => loaded.usePrivateBalanceStore.getState().unlock({
    wallet: 'wallet-1', getToken: async () => 'token', sign: async () => new Uint8Array(64).fill(9),
  });
  return { state: () => loaded.usePrivateBalanceStore.getState(), subscribe: (listener) => loaded.usePrivateBalanceStore.subscribe(listener), calls, clients, marks, unlock };
}

test('a first unlock registers, links and reads the balance, in that order', async () => {
  const app = store();
  await app.state().load('wallet-1', async () => 'token');
  assert.equal(app.state().phase, 'locked');
  await app.unlock();
  assert.deepEqual(app.calls.map((call) => call[0]), ['open', 'register', 'linkProof', 'link', 'balances']);
  assert.equal(app.state().phase, 'open');
  assert.equal(app.state().usdc, '2500000');
  assert.equal(app.state().privateAddress, 'private-1');
  app.state().lock();
});

test('a returning wallet that opens the same account skips registration', async () => {
  const app = store({ status: { enabled: true, network: 'mainnet', appId: 'app', userId: 'user', privateAddress: 'private-1' } });
  await app.state().load('wallet-1', async () => 'token');
  await app.unlock();
  assert.deepEqual(app.calls.map((call) => call[0]), ['open', 'balances']);
  assert.equal(app.state().phase, 'open');
  app.state().lock();
});

test('a wallet that opens a different account than the one on record is stopped before anything is registered', async () => {
  const app = store({ address: 'private-OTHER', status: { enabled: true, network: 'mainnet', appId: 'app', userId: 'user', privateAddress: 'private-1' } });
  await app.state().load('wallet-1', async () => 'token');
  await app.unlock();
  assert.deepEqual(app.calls.map((call) => call[0]), ['open']);
  assert.equal(app.state().phase, 'locked');
  assert.equal(app.state().error, 'mismatch');
  assert.equal(app.clients[0].terminated, true);
  assert.equal(app.state().usdc, undefined);
});

test('a failed link leaves the balance locked and the worker closed', async () => {
  const app = store({ linkFails: true });
  await app.state().load('wallet-1', async () => 'token');
  await app.unlock();
  assert.equal(app.state().phase, 'locked');
  assert.equal(app.state().error, 'failed');
  assert.equal(app.clients[0].terminated, true);
});

test('locking and a wallet change both end the worker and drop the balance', async () => {
  const app = store();
  await app.state().load('wallet-1', async () => 'token');
  await app.unlock();
  app.state().lock();
  assert.equal(app.clients[0].terminated, true);
  assert.equal(app.state().phase, 'locked');
  assert.equal(app.state().usdc, undefined);

  await app.unlock();
  assert.equal(app.state().phase, 'open');
  app.state().reset();
  assert.equal(app.clients[1].terminated, true);
  assert.equal(app.state().phase, 'unknown');
  assert.equal(app.state().wallet, undefined);
  await assert.rejects(app.state().cashOut('1'), /Unlock your private balance first/);
});

test('signing out mid-unlock ends the worker that already holds the key, and the unlock goes no further', async () => {
  let release;
  const app = store({ openGate: new Promise((resolve) => { release = resolve; }) });
  await app.state().load('wallet-1', async () => 'token');
  const unlocking = app.unlock();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(app.clients.length, 1);
  app.state().reset();
  assert.equal(app.clients[0].terminated, true);
  release();
  await unlocking;
  assert.deepEqual(app.calls.map((call) => call[0]), ['open']);
  assert.equal(app.state().phase, 'unknown');
  assert.equal(app.state().usdc, undefined);
});

test('checking a pending cash out reads its transaction and refreshes once it settles', async () => {
  const app = store({ status: { enabled: true, network: 'mainnet', appId: 'app', userId: 'user', privateAddress: 'private-1' } });
  await app.state().load('wallet-1', async () => 'token');
  await app.unlock();
  const sent = await app.state().cashOut('1');
  assert.deepEqual(sent, { state: 'pending', signature: 'sig', blockhash: 'hash' });
  app.calls.length = 0;
  assert.equal(await app.state().cashOutStatus('sig', 'hash'), 'landed');
  assert.deepEqual(app.calls.map((call) => call[0]), ['txStatus', 'balances']);
  app.state().lock();
  await assert.rejects(app.state().cashOutStatus('sig', 'hash'), /Unlock your private balance first/);
});

test('a warmed worker is reused by the unlock, and holds nothing until the signature', async () => {
  const app = store({ status: { enabled: true, network: 'mainnet', appId: 'app', userId: 'user', privateAddress: 'private-1' } });
  await app.state().load('wallet-1', async () => 'token');
  app.state().prewarm(async () => 'token');
  app.state().prewarm(async () => 'token');
  assert.equal(app.clients.length, 1);
  assert.deepEqual(app.calls.map((call) => call[0]), ['warm']);
  await app.unlock();
  assert.equal(app.clients.length, 1);
  assert.deepEqual(app.calls.map((call) => call[0]), ['warm', 'open', 'balances']);
  assert.equal(app.state().phase, 'open');
  app.state().prewarm(async () => 'token');
  assert.equal(app.clients.length, 1, 'no warming once open');
  app.state().lock();
});

test('locking or signing out ends a warmed worker', async () => {
  const app = store();
  await app.state().load('wallet-1', async () => 'token');
  app.state().prewarm(async () => 'token');
  app.state().reset();
  assert.equal(app.clients[0].terminated, true);
});

test('the unlock reports each step, and clears it when done', async () => {
  const app = store();
  await app.state().load('wallet-1', async () => 'token');
  const steps = [];
  const stop = app.subscribe((state) => { if (state.step && steps.at(-1) !== state.step) steps.push(state.step); });
  await app.unlock();
  stop();
  assert.deepEqual(steps, ['signing', 'opening', 'registering', 'reading']);

  const returning = store({ status: { enabled: true, network: 'mainnet', appId: 'app', userId: 'user', privateAddress: 'private-1' } });
  await returning.state().load('wallet-1', async () => 'token');
  const seen = [];
  const stopReturning = returning.subscribe((state) => { if (state.step && seen.at(-1) !== state.step) seen.push(state.step); });
  await returning.unlock();
  stopReturning();
  assert.deepEqual(seen, ['signing', 'opening', 'reading'], 'a returning account also shows the read');
  returning.state().lock();
  assert.equal(app.state().step, undefined);
  app.state().lock();
});

test('an unlock marks the device before the worker can save a snapshot', async () => {
  const app = store();
  await app.state().load('wallet-1', async () => 'token');
  await app.unlock();
  assert.equal(app.marks.length, 1);
  app.state().lock();
});

test('a browser that refuses workers leaves the balance locked with an error, not stuck unlocking', async () => {
  const app = store({ workerFails: true });
  await app.state().load('wallet-1', async () => 'token');
  app.state().prewarm(async () => 'token');
  await app.unlock();
  assert.equal(app.state().phase, 'locked');
  assert.equal(app.state().error, 'failed');
  assert.equal(app.state().step, undefined);
});

test('the feature stays hidden when the server reports it off', async () => {
  const app = store({ status: { enabled: false, network: 'mainnet', appId: null, userId: null, privateAddress: null } });
  await app.state().load('wallet-1', async () => 'token');
  assert.equal(app.state().phase, 'unavailable');
  await app.unlock();
  assert.deepEqual(app.calls, []);
});

// ------------------------------------------------------------------ page policy

test('the page policy allows WebAssembly and the enclave policy host without allowing eval', () => {
  const config = readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8');
  assert.match(config, /"script-src", "'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", turnstile, \.\.\.\(isDev \? \["'unsafe-eval'"\] : \[\]\)/);
  assert.match(config, /const privateBalance = \["https:\/\/d3gbdb0egjwcw9\.cloudfront\.net"\]/);
});

// ------------------------------------------------------------------ dropped sends

test('a send Solana dropped is built and sent again; nothing else is retried', async () => {
  const { retryDropped } = load('../services/private-balance/retry-dropped.ts');
  const txError = (state) => Object.assign(new Error(state), { name: 'SolanaTxError', state });
  let calls = 0;
  assert.equal(await retryDropped(async () => { if (++calls < 2) throw txError('dropped'); return 'landed'; }), 'landed');
  assert.equal(calls, 2);

  calls = 0;
  await assert.rejects(retryDropped(async () => { calls++; throw txError('dropped'); }), /dropped/);
  assert.equal(calls, 2, 'gives up after two attempts');

  for (const error of [txError('failed'), Object.assign(new Error('relay'), { name: 'SolanaRelayError', maybeSent: true }), new Error('too low')]) {
    calls = 0;
    await assert.rejects(retryDropped(async () => { calls++; throw error; }));
    assert.equal(calls, 1, `${error.name} ${error.message} is not retried`);
  }
});

// ------------------------------------------------------------------ snapshots on this device

function snapshotModule({ marker, fail = false } = {}) {
  const local = new Map(marker ? [['oren.privateBalance.snapshots', '1']] : []);
  const deleted = [];
  const window = {
    localStorage: {
      getItem: (key) => local.get(key) ?? null,
      setItem: (key, value) => local.set(key, value),
      removeItem: (key) => local.delete(key),
    },
  };
  const indexedDB = {
    open() { throw new Error('storage blocked'); },
    deleteDatabase(name) {
      if (fail) throw new Error('storage blocked');
      deleted.push(name);
      const request = {};
      setImmediate(() => request.onsuccess?.());
      return request;
    },
  };
  const loaded = load('../services/private-balance/snapshot-store.ts', {}, { window, indexedDB, crypto: globalThis.crypto, TextEncoder });
  return { ...loaded, local, deleted };
}

test('the snapshot key hashes the wallet, so the address is not stored in plain text', async () => {
  const { snapshotKey } = snapshotModule();
  const key = await snapshotKey('https://api.oren.finance/', 'Wallet111', 0);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(key.includes('Wallet111'), false);
  assert.equal(key, await snapshotKey('https://api.oren.finance', 'Wallet111', 0));
  assert.notEqual(key, await snapshotKey('https://api.oren.finance', 'Wallet222', 0));
});

test('a storage failure never breaks an unlock: load finds nothing and save is skipped', async () => {
  const { snapshotStore } = snapshotModule();
  const store = snapshotStore('key');
  assert.equal(await store.load(), undefined);
  await store.save('sealed');
});

test('sign-out deletes the snapshots only when this device saved some', async () => {
  const none = snapshotModule();
  none.forgetSnapshots();
  assert.deepEqual(none.deleted, []);

  const saved = snapshotModule();
  saved.markSnapshotsSaved();
  saved.forgetSnapshots();
  assert.deepEqual(saved.deleted, ['oren-private-balance']);
  await tick();
  assert.equal(saved.local.has('oren.privateBalance.snapshots'), false);

  const blocked = snapshotModule({ marker: true, fail: true });
  blocked.forgetSnapshots();
  assert.equal(blocked.local.get('oren.privateBalance.snapshots'), '1', 'kept, so the next sign-out tries again');
});

test('unlock timings stay out of the console unless this device opted in', () => {
  const local = new Map();
  const { privateBalanceDebug } = load('../services/private-balance/debug.ts', {}, {
    window: { localStorage: { getItem: (key) => local.get(key) ?? null } },
  });
  assert.equal(privateBalanceDebug(), false);
  local.set('oren.debug.privateBalance', '1');
  assert.equal(privateBalanceDebug(), true);
  const blocked = load('../services/private-balance/debug.ts', {}, {
    window: { get localStorage() { throw new Error('blocked'); } },
  });
  assert.equal(blocked.privateBalanceDebug(), false);
});
