import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { resolveSolanaAccount, resolveSolanaWallet } from '../services/wallet-selection.ts';
import { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';

const require = createRequire(import.meta.url);
const privyRequire = createRequire(require.resolve('@privy-io/react-auth/solana'));
const { ConnectedStandardSolanaWallet } = privyRequire('@privy-io/js-sdk-core');
const externalExports = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../services/external-approval.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: externalExports, require, Uint8Array, atob, btoa, Date });
const privateBalanceProtocol = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../services/private-balance/protocol.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: privateBalanceProtocol, JSON });
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
// Execute the real session component with a minimal hook scheduler and controllable SDK.
function session(createWallet, { deployment = "production", pathname = "/app", onSignedIn } = {}) {
  const slots = [], effects = [];
  let cursor = 0, otpResult, emailLogin, modal, walletContext, onboarding;
  let walletLoginComplete, otpGate;
  let authorizationRequest = { version: 1 };
  let transactionSigner = async () => { throw new Error('unexpected signing'); };
  const sdk = { ready: true, authenticated: true, user: { id: 'alice', email: { address: 'alice@example.test' }, linkedAccounts: [] }, logout: async () => {}, linkWallet() {}, getAccessToken: async () => 'token' };
  const walletSdk = { ready: true, wallets: [] };
  class SigningImplementation {
    #sign;
    constructor(sign) { this.#sign = sign; }
    signMessage(input) { return this.#sign(input); }
  }
  class PrivyStandardWallet {
    constructor(signMessage) {
      this.name='Privy'; this.isPrivyWallet=true;
      this.accounts=[{address:'11111111111111111111111111111111',publicKey:new Uint8Array(32),chains:['solana:mainnet'],features:['solana:signMessage']}];
      const implementation=new SigningImplementation(signMessage);
      // Match the installed Privy wrapper: it extracts an unbound class method.
      this.features={
        'privy:':{privy:{signMessage:implementation.signMessage}},
        'solana:signMessage':{version:'1.0.0',signMessage:async(...inputs)=>{
          const results=[];
          for(const {account,...input} of inputs) {
            const result=await implementation.signMessage({...input,address:account.address});
            results.push({...result,signedMessage:input.message});
          }
          return results;
        }},
      };
    }
  }
  const standardSdk = { ready: true, wallets: [] };
  let messageSigner = ({wallet,message}) => wallet.signMessage({message});
  const effect = (fn, deps) => {
    const i = cursor++;
    if (!slots[i] || deps.some((dep, j) => !Object.is(dep, slots[i].deps[j]))) {
      effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; });
    }
  };
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(fn) { return fn; }, useEffect: effect, useLayoutEffect: effect,
  };
  let resets = 0;
  const state = { reset() {}, resetPrivateFeeds() { resets++; }, resetAll() { resets++; }, clearCopy() {}, initialize() {}, setWalletState() {} };
  const store = { getState: () => state };
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL('../components/auth/privy-session.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(code, {
    exports, URL, TextEncoder, btoa, setTimeout, process: { env: { NEXT_PUBLIC_DEPLOYMENT_ENV: deployment } }, window: { location: { href: 'https://oren.finance/app' }, localStorage: { getItem: () => null, setItem() {} } },
    require(id) {
      if (id === 'react') return react;
      if (id === '@/services/external-approval') return externalExports;
      if (id === '@privy-io/react-auth') return {
        useLogin: ({ onComplete }) => { walletLoginComplete = onComplete; return { login() {} }; },
        useLinkAccount: () => ({ linkEmail: () => sdk.linkEmail?.(), linkWallet: () => sdk.linkWallet?.() }),
        useAuthorizationSignature: () => ({ generateAuthorizationSignature: async () => ({ signature: 'request-signature' }) }),
        useSigners: () => ({ addSigners: async () => {}, removeSigners: async () => {} }),
        usePrivy: () => sdk,
        useLoginWithEmail: ({ onComplete }) => ({
          sendCode: async () => {},
          loginWithCode: async () => {
            if (otpGate) await otpGate;
            if (!otpResult) throw new Error('Invalid code');
            onComplete(otpResult);
          },
        }),
      };
      if (id === '@privy-io/react-auth/solana') return { useStandardWallets: () => standardSdk, useWallets: () => walletSdk, useCreateWallet: () => ({ createWallet }), useSignMessage: () => ({ signMessage: (...args) => messageSigner(...args) }), useSignTransaction: () => ({ signTransaction: input => transactionSigner(input) }) };
      if (id === 'next/navigation') return { usePathname: () => pathname };
      if (id === '@/store') return Object.fromEntries(['useAgentStore','useExecutionStore','usePortfolioStore','usePrivateBalanceStore','useWalletStore'].map(k => [k, store]));
      if (id === '@/services/wallet-session') return { invalidateWalletSession() {}, walletSessionIsCurrent: () => () => true };
      if (id === '@/lib/query/client') return { getQueryClient: () => ({ removeQueries() { resets++; } }) };
      if (id === '@/lib/query/keys') return { queryKeys: { wallet: { all: ['wallet'] }, account: { all: ['account'] }, market: { forYouAll: ['market', 'for-you'] }, mcp: { all: ['mcp'] } } };
      if (id === '@/services/approval-service') return { getApprovalAuthorizationRequest: async () => authorizationRequest };
      if (id === '@/services/agent-service') return { setAgentTokenProvider() {} };
      if (id === '@/services/private-balance/snapshot-store') return { forgetSnapshots() {} };
      if (id === '@/services/privy-signer') return { createPrivySigner: () => ({}) };
      if (id === '@/services/private-balance/protocol') return privateBalanceProtocol;
      if (id === '@/services/wallet-selection') return { resolveSolanaAccount, resolveSolanaWallet };
      if (id === './auth-context') return { AuthContext: { Provider: 'auth' } };
      if (id === './email-login') return { EmailLogin: 'email-login' };
      if (id === './personalization-dialog') return { PersonalizationDialog: 'onboarding' };
      if (id === '@/components/auth/wallet-context') return { WalletContext: { Provider: 'wallet' } };
      if (id === './wallet-modal-context') return { WalletModalContext: { Provider: 'wallet-modal' } };
      return require(id);
    },
  });
  function render() {
    cursor = 0;
    const tree = exports.PrivySession({ children: null, onSignedIn });
    walletContext = tree.props.children.props.value;
    modal = tree.props.children.props.children.props.value;
    const children = tree.props.children.props.children.props.children;
    onboarding = children.find(child => child?.type === 'onboarding');
    const formChildren = onSignedIn
      ? children.find(child => child?.type === Symbol.for('react.fragment'))?.props.children
      : children.find(child => child?.type === 'dialog').props.children;
    emailLogin = formChildren?.find(child => child?.type === 'email-login');
    while (effects.length) effects.shift()();
    return tree.props.value;
  }
  function submitOtp(result) {
    otpResult = result;
    return emailLogin.props.loginWithCode({ code: '123456' });
  }
  return { sdk, walletSdk, standardSdk, setAuthorizationRequest: request => { authorizationRequest = request; }, setTransactionSigner: signer => { transactionSigner = signer; }, completeWalletLogin: result => walletLoginComplete(result), setMessageSigner: signer => { messageSigner = signer; }, embeddedSigner: signer => new PrivyStandardWallet(signer), render, wallet: () => walletContext, resetCount: () => resets, requestConnection: () => modal.setVisible(true), isLoginOpen: () => modal.visible, submitOtp, holdOtp: gate => { otpGate = gate; }, onboarding: () => onboarding };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

const verifiedSignup = {
  user: { id: 'alice' },
  isNewUser: true,
  wasAlreadyAuthenticated: false,
  loginMethod: 'email',
};

test('the login page verifies inline and carries the first deposit into the app after personalization', async () => {
  const redirects = [];
  let creations = 0;
  const app = session(async () => { creations++; }, {
    deployment: 'preview', pathname: '/login', onSignedIn: deposit => redirects.push(deposit),
  });
  app.sdk.authenticated = false;
  app.render();
  assert.equal(app.isLoginOpen(), false);
  await app.submitOtp(verifiedSignup);
  app.sdk.authenticated = true;
  app.render();
  assert.deepEqual(redirects, []);
  app.onboarding().props.onFinish();
  app.render();
  assert.deepEqual(redirects, [true]);
  assert.equal(creations, 0);
});

test('the login page waits for login completion even when Privy reports the session first', async () => {
  const redirects = [];
  const app = session(async () => {}, {
    deployment: 'preview', pathname: '/login', onSignedIn: deposit => redirects.push(deposit),
  });
  app.sdk.authenticated = false;
  app.render();
  const gate = deferred();
  app.holdOtp(gate.promise);
  const submitted = app.submitOtp(verifiedSignup);
  app.render();
  app.sdk.authenticated = true;
  app.render();
  assert.deepEqual(redirects, []);
  gate.resolve();
  await submitted;
  app.render();
  assert.deepEqual(redirects, []);
  assert.ok(app.onboarding());
  app.onboarding().props.onFinish();
  app.render();
  assert.deepEqual(redirects, [true]);
});

test('the login page takes an existing session straight to the app', () => {
  const redirects = [];
  const app = session(async () => {}, { pathname: '/login', onSignedIn: deposit => redirects.push(deposit) });
  app.render();
  assert.deepEqual(redirects, [false]);
});

test('fresh preview OTP opens personalization before deposit even while the wallet is preparing', async () => {
  const wallet = deferred();
  const app = session(() => wallet.promise, { deployment: 'preview' });
  app.sdk.authenticated = false;
  app.render().open();
  app.render();
  assert.equal(app.isLoginOpen(), true);
  assert.equal(app.onboarding(), undefined);

  await assert.rejects(app.submitOtp(), /Invalid code/);
  assert.equal(app.render().depositOpen, false);
  assert.equal(app.isLoginOpen(), true);
  assert.equal(app.onboarding(), undefined);

  await app.submitOtp(verifiedSignup);
  app.sdk.authenticated = true;
  assert.equal(app.render().depositOpen, false);
  assert.equal(app.isLoginOpen(), false);
  assert.ok(app.onboarding());
  app.render().openDeposit();
  assert.equal(app.render().depositOpen, false);
  app.onboarding().props.onFinish();
  assert.equal(app.render().depositOpen, true);
  assert.equal(app.onboarding(), undefined);
  app.render().closeDeposit();
  assert.equal(app.render().depositOpen, false);
  assert.equal(app.onboarding(), undefined);
});

test('restored and returning sessions, and MCP signup, never show personalization', async () => {
  const preview = { deployment: 'preview' };
  for (const [options, event] of [
    [preview, { ...verifiedSignup, wasAlreadyAuthenticated: true }],
    [preview, { ...verifiedSignup, isNewUser: false }],
    [{ ...preview, pathname: '/connect/mcp' }, verifiedSignup],
  ]) {
    const app = session(async () => {}, options);
    app.sdk.authenticated = false;
    app.render().open();
    app.render();
    await app.submitOtp(event);
    app.sdk.authenticated = true;
    app.render();
    assert.equal(app.onboarding(), undefined);
  }
});

test('changing accounts clears personalization and its queued deposit', async () => {
  const app = session(async () => {}, { deployment: 'preview' });
  app.sdk.authenticated = false;
  app.render().open();
  app.render();
  await app.submitOtp(verifiedSignup);
  app.sdk.authenticated = true;
  app.render();
  assert.ok(app.onboarding());
  app.sdk.user = { id: 'bob', email: { address: 'bob@example.test' }, linkedAccounts: [] };
  app.render();
  assert.equal(app.onboarding(), undefined);
  assert.equal(app.render().depositOpen, false);
});

const permission = 'Oren chat trading permission\n{"action":"prepare"}';
const permissionAddress = '11111111111111111111111111111111';
function permissionSession() {
  const app = session(async () => { throw new Error('must not create another wallet'); });
  app.sdk.user.linkedAccounts = [{ type: 'wallet', chainType: 'solana', walletClientType: 'privy', address: permissionAddress }];
  return app;
}
test('permission signing restores the exact embedded account before connected wallet discovery', async () => {
  const app = permissionSession();
  app.walletSdk.ready = false;
  let calls = 0;
  app.standardSdk.wallets = [app.embeddedSigner(async ({address,message}) => {
    calls++;
    assert.equal(address,permissionAddress);
    assert.equal(new TextDecoder().decode(message),permission);
    return {signature:new Uint8Array([1,2,3])};
  })];
  assert.equal(await app.render().signTradePermission(permissionAddress,permission),'AQID');
  assert.equal(calls,1);
});
test('the installed connected-wallet class and standard feature preserve private signer receivers', async () => {
  const app=permissionSession();let calls=0;
  const standard=app.embeddedSigner(async()=>{calls++;return {signature:new Uint8Array([1,2,3])};});
  assert.throws(()=>standard.features['privy:'].privy.signMessage({message:new Uint8Array([1]),address:permissionAddress}),/private/i);
  app.walletSdk.wallets=[new ConnectedStandardSolanaWallet({wallet:standard,account:standard.accounts[0]})];
  assert.equal(await app.render().signTradePermission(permissionAddress,permission),'AQID');
  assert.equal(calls,1);
});
test('legacy readiness cannot block the selected embedded account when SDK account lists are empty', async () => {
  const app=permissionSession();app.walletSdk.ready=false;
  let calls=0;
  const standard=app.embeddedSigner(async({address})=>{
    calls++;assert.equal(address,permissionAddress);
    return {signature:new Uint8Array([1,2,3])};
  });
  const native=standard.features['solana:signMessage'].signMessage;
  standard.features['solana:signMessage'].signMessage=(input)=>{
    assert.equal(input.account.address,permissionAddress);
    assert.equal(input.account.publicKey.length,32);
    return native(input);
  };
  standard.accounts=[];app.standardSdk.wallets=[standard];
  assert.equal(await app.render().signTradePermission(permissionAddress,permission),'AQID');
  assert.equal(calls,1);
});
test('a standard wallet without the exact owned account cannot sign a permission', async () => {
  const app=permissionSession();
  const standard=app.embeddedSigner(async()=>{throw new Error('must not sign another account');});
  standard.accounts=[{...standard.accounts[0],address:'other-address'}];
  app.standardSdk.wallets=[standard];
  await assert.rejects(app.render().signTradePermission(permissionAddress,permission),/still restoring/);
});
test('permission signing refuses a different wallet or unrelated message before Privy', async () => {
  const app = permissionSession();
  app.standardSdk.wallets = [app.embeddedSigner(async () => { throw new Error('must not reach Privy'); })];
  const auth=app.render();
  await assert.rejects(auth.signTradePermission('other-wallet',permission),/active wallet/);
  await assert.rejects(auth.signTradePermission(permissionAddress,'other message'),/active wallet/);
});
test('opening a private balance signs only the fixed account message with the active wallet', async () => {
  const app = permissionSession();
  const signature = Uint8Array.from({ length: 64 }, (_, index) => index);
  let calls = 0;
  app.standardSdk.wallets = [app.embeddedSigner(async ({ address, message }) => {
    calls++;
    assert.equal(address, permissionAddress);
    assert.equal(new TextDecoder().decode(message), privateBalanceProtocol.PRIVATE_ACCOUNT_MESSAGE);
    return { signature };
  })];
  const auth = app.render();
  assert.deepEqual(Array.from(await auth.signPrivateAccountMessage(permissionAddress)), Array.from(signature));
  assert.equal(calls, 1);
  // The method takes a wallet and nothing else: a caller cannot choose the text.
  assert.equal(auth.signPrivateAccountMessage.length, 1);
});
test('opening a private balance refuses another wallet and a signature that is not 64 bytes', async () => {
  const app = permissionSession();
  let calls = 0;
  app.standardSdk.wallets = [app.embeddedSigner(async () => { calls++; return { signature: new Uint8Array([1, 2, 3]) }; })];
  const auth = app.render();
  await assert.rejects(auth.signPrivateAccountMessage('other-wallet'), /active wallet/);
  assert.equal(calls, 0);
  await assert.rejects(auth.signPrivateAccountMessage(permissionAddress), /can't open a private balance/);
});
test('an account change while the private balance signature is pending discards it', async () => {
  const app = permissionSession();
  const pending = deferred();
  app.standardSdk.wallets = [app.embeddedSigner(() => pending.promise)];
  const result = app.render().signPrivateAccountMessage(permissionAddress);
  app.sdk.user = { ...app.sdk.user, id: 'bob' };
  app.render();
  const signature = new Uint8Array(64).fill(7);
  pending.resolve({ signature });
  await assert.rejects(result, /wallet changed/i);
  assert.ok(signature.every((byte) => byte === 0), 'the late signature is wiped');
});
test('permission signing reports restoration instead of opening an external wallet', async () => {
  const app=permissionSession();
  app.standardSdk.wallets=[{name:'external',features:{'privy:':{privy:{signMessage:()=>{throw new Error('must not reach external wallet');}}}}}];
  await assert.rejects(app.render().signTradePermission(permissionAddress,permission),/still restoring/);
});
test('a rejected connected-wallet prompt never falls back to a second signer prompt', async () => {
  const app=permissionSession();
  app.walletSdk.wallets=[{address:permissionAddress}];
  app.setMessageSigner(async()=>{throw new Error('user rejected');});
  app.standardSdk.wallets=[app.embeddedSigner(async()=>{throw new Error('must not retry');})];
  await assert.rejects(app.render().signTradePermission(permissionAddress,permission),/user rejected/);
});
test('an account change during permission confirmation discards its late signature', async () => {
  const app=permissionSession();
  const pending=deferred();
  app.standardSdk.wallets=[app.embeddedSigner(()=>pending.promise)];
  const result=app.render().signTradePermission(permissionAddress,permission);
  app.sdk.user={id:'bob',linkedAccounts:[]}; app.render();
  pending.resolve({signature:new Uint8Array([1,2,3])});
  await assert.rejects(result,/wallet changed/);
});
test('a stale permission callback cannot sign after switching the selected wallet', async () => {
  const app=permissionSession();
  const second='SysvarRent111111111111111111111111111111111';
  app.sdk.user.linkedAccounts.push({type:'wallet',chainType:'solana',walletClientType:'privy',address:second});
  app.standardSdk.wallets=[app.embeddedSigner(async()=>{throw new Error('must not sign stale account');})];
  const auth=app.render(); auth.selectWallet(second); app.render();
  await assert.rejects(auth.signTradePermission(permissionAddress,permission),/active wallet/);
});
test('sign-out during permission confirmation discards the late signature', async () => {
  const app=permissionSession(); const pending=deferred();
  app.standardSdk.wallets=[app.embeddedSigner(()=>pending.promise)];
  const result=app.render().signTradePermission(permissionAddress,permission);
  app.sdk.authenticated=false; app.sdk.user=null; app.render();
  pending.resolve({signature:new Uint8Array([1,2,3])});
  await assert.rejects(result,/wallet changed/);
});

test('an already loaded owned wallet stays available while SDK discovery refreshes', async () => {
  const app = session(async () => { throw new Error('must not recreate an existing wallet'); });
  const address = '11111111111111111111111111111111';
  app.sdk.user.linkedAccounts = [{ type: 'wallet', chainType: 'solana', walletClientType: 'privy', address }];
  app.walletSdk.wallets = [{ address, standardWallet: { name: 'Privy' } }];
  assert.equal(app.render().address, address);
  const loadedResets = app.resetCount();
  app.walletSdk.ready = false;
  const auth = app.render();
  assert.equal(auth.address, address);
  assert.equal(auth.ready, true);
  assert.equal(app.wallet().connected, true);
  assert.equal(app.wallet().connecting, false);
  assert.equal(app.wallet().signTransaction, undefined);
  await assert.rejects(app.wallet().sendTransaction(), /Review and confirm/);
  assert.equal(app.resetCount(), loadedResets);
  app.sdk.user = { id: 'bob', email: { address: 'bob@example.test' }, linkedAccounts: [] };
  assert.equal(app.render().address, undefined);
  assert.equal(app.wallet().connected, false);
});

test('a trade connect request during Privy wallet restoration never links another wallet', () => {
  let links = 0, creations = 0;
  const app = session(async () => { creations++; });
  app.sdk.linkWallet = () => { links++; };
  app.sdk.user.linkedAccounts = [{ type: 'wallet', chainType: 'solana', walletClientType: 'privy', address: '11111111111111111111111111111111' }];
  app.walletSdk.ready = false;
  app.render(); app.requestConnection();
  const auth = app.render();
  assert.equal(links, 0);
  assert.equal(creations, 0);
  assert.equal(auth.depositOpen, false);
  assert.equal(app.isLoginOpen(), false);
  app.walletSdk.ready = true;
  app.walletSdk.wallets = [{ address: '11111111111111111111111111111111', standardWallet: { name: 'Privy' } }];
  const restored = app.render();
  assert.equal(restored.address, '11111111111111111111111111111111');
  app.requestConnection();
  assert.equal(links, 0);
  assert.equal(creations, 0);
});

test('a signed-out trade connect request opens sign-in without linking a wallet', () => {
  let links = 0;
  const app = session(async () => {});
  app.sdk.linkWallet = () => { links++; };
  app.sdk.user = null; app.sdk.authenticated = false;
  app.render(); app.requestConnection();
  assert.equal(app.render().authenticated, false);
  assert.equal(app.isLoginOpen(), true);
  assert.equal(links, 0);
});

test('email sign-in automatically creates one wallet despite rerenders and simultaneous retry', async () => {
  const pending = deferred(); let calls = 0;
  const app = session(() => { calls++; return pending.promise; });
  app.render();
  assert.equal(calls, 1);
  const auth = app.render();
  assert.equal(auth.authenticated, true);
  assert.equal(auth.walletPreparing, true);
  await auth.createWallet();
  app.render();
  assert.equal(calls, 1);
  pending.resolve({}); await settle();
  app.render(); app.render();
  assert.equal(calls, 1);
});

test('failed automatic setup stops retrying until an explicit recovery request', async () => {
  let calls = 0;
  const app = session(async () => { calls++; throw new Error('network'); });
  app.render(); await settle();
  const auth = app.render();
  assert.match(auth.error, /retry/i);
  app.render(); await settle(); assert.equal(calls, 1);
  await auth.createWallet(); assert.equal(calls, 2);
});

test('existing embedded wallets and unrestored sessions do not create another wallet', () => {
  let calls = 0;
  const app = session(async () => { calls++; });
  app.sdk.user.linkedAccounts = [{ type: 'wallet', chainType: 'solana', walletClientType: 'privy', address: '11111111111111111111111111111111' }];
  app.render(); assert.equal(calls, 0);
  app.sdk.user = { id: 'bob', email: { address: 'bob@example.test' }, linkedAccounts: [] }; app.walletSdk.ready = false; app.sdk.ready = false;
  app.render(); assert.equal(calls, 0);
  app.sdk.ready = true; app.render(); assert.equal(calls, 1);
});

test('server trading restores the authenticated embedded address without browser wallet discovery', () => {
  let creations = 0;
  const app = session(async () => { creations++; });
  const address = '11111111111111111111111111111111';
  app.sdk.user.linkedAccounts = [{ type: 'wallet', chainType: 'solana', walletClientType: 'privy', address }];
  app.walletSdk.ready = false;
  const restored = app.render();
  assert.equal(restored.ready, true);
  assert.equal(restored.address, address);
  assert.equal(restored.walletPreparing, false);
  assert.equal(app.wallet().publicKey.toBase58(), address);
  assert.equal(app.wallet().connected, true);
  const resetCount = app.resetCount();
  app.walletSdk.ready = true;
  app.walletSdk.wallets = [{ address, standardWallet: { name: 'Privy' } }];
  assert.equal(app.render().address, address);
  assert.equal(app.resetCount(), resetCount);
  assert.equal(creations, 0);
  app.sdk.user = { id: 'bob', email: { address: 'bob@example.test' }, linkedAccounts: [] }; app.sdk.ready = false;
  assert.equal(app.render().address, undefined);
  assert.equal(app.wallet().connected, false);
});

test('signed-out sessions are ready without browser discovery and ignore stale wallet objects', () => {
  const app = session(async () => { throw new Error('must not create while signed out'); });
  app.sdk.authenticated = false; app.sdk.user = null; app.walletSdk.ready = false;
  app.walletSdk.wallets = [{ address: '11111111111111111111111111111111', standardWallet: { name: 'Privy' } }];
  const auth = app.render();
  assert.equal(auth.ready, true);
  assert.equal(auth.address, undefined);
  assert.equal(auth.authenticated, false);
});

test('an external wallet is the selected account and prevents automatic embedded setup', () => {
  let creations = 0;
  const app = session(async () => { creations++; });
  app.sdk.user.linkedAccounts = [{ type: 'wallet', chainType: 'solana', walletClientType: 'phantom', address: '11111111111111111111111111111111' }];
  app.walletSdk.ready = false;
  assert.equal(app.render().address, '11111111111111111111111111111111');
  assert.equal(app.render().walletKind, 'external');
  assert.equal(app.render().walletConnected, false);
  assert.equal(creations, 0);
});

test('late setup failure from a previous user cannot overwrite the next account', async () => {
  const old = deferred(), next = deferred(); let calls = 0;
  const app = session(() => ++calls === 1 ? old.promise : next.promise);
  app.render();
  app.sdk.user = { id: 'bob', email: { address: 'bob@example.test' }, linkedAccounts: [] }; app.render();
  assert.equal(calls, 2);
  old.reject(new Error('old failure')); await settle();
  const auth = app.render(); assert.equal(auth.error, undefined); assert.equal(auth.busy, true);
  next.resolve({}); await settle(); assert.equal(app.render().busy, false);
});

test('new signup opens deposit in place and closing it preserves the app route', async () => {
  const app = session(async () => {});
  app.sdk.authenticated = false;
  app.render().open();
  app.render();
  await app.submitOtp(verifiedSignup);
  app.sdk.authenticated = true;
  assert.equal(app.render().depositOpen, true);
  app.render().closeDeposit(); assert.equal(app.render().depositOpen, false);
  app.render().openDeposit(); assert.equal(app.render().depositOpen, true);
});

test('signed-out sessions render safely and cannot create wallets', () => {
  let calls = 0;
  const app = session(async () => { calls++; });
  app.sdk.user = null; app.sdk.authenticated = false;
  const auth = app.render();
  assert.equal(auth.authenticated, false);
  assert.equal(auth.error, undefined);
  assert.equal(calls, 0);
});

test('sign-out remains available while wallet setup is pending', async () => {
  const pending = deferred();
  const app = session(() => pending.promise);
  let loggedOut = false;
  app.sdk.logout = async () => { loggedOut = true; };
  app.render(); await app.render().signOut();
  assert.equal(loggedOut, true);
  app.sdk.authenticated = false; app.sdk.user = null; app.render();
  pending.reject(new Error('late failure')); await settle();
  assert.equal(app.render().error, undefined);
});

function externalSession() {
  const owner = Keypair.generate();
  const address = owner.publicKey.toBase58();
  const app = session(async () => { assert.fail('wallet login must not create an embedded wallet'); });
  app.sdk.user = { id: 'alice', linkedAccounts: [{ type: 'wallet', chainType: 'solana', walletClientType: 'phantom', address }] };
  app.walletSdk.wallets = [{ address, standardWallet: { name: 'Phantom' } }];
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: owner.publicKey,
    recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: [SystemProgram.transfer({
      fromPubkey: owner.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1,
    })] }).compileToV0Message());
  app.setAuthorizationRequest({ signingMode: 'external', approvalId: 'review', wallet: address,
    transaction: Buffer.from(tx.serialize()).toString('base64'), network: 'mainnet', expiresAt: new Date(Date.now() + 60000).toISOString() });
  app.setTransactionSigner(async ({ wallet, transaction, chain }) => {
    assert.equal(wallet.address, address); assert.equal(chain, 'solana:mainnet');
    const signed = VersionedTransaction.deserialize(transaction); signed.sign([owner]);
    return { signedTransaction: signed.serialize() };
  });
  return { app, address };
}

test('wallet-only signup selects the login wallet without email, deposit or embedded creation', () => {
  const { app, address } = externalSession();
  app.render();
  app.completeWalletLogin({ user: app.sdk.user, isNewUser: true, wasAlreadyAuthenticated: false,
    loginMethod: 'wallet', loginAccount: app.sdk.user.linkedAccounts[0] });
  const auth = app.render();
  assert.equal(auth.userId, 'alice'); assert.equal(auth.email, undefined);
  assert.equal(auth.address, address); assert.equal(auth.walletKind, 'external');
  assert.equal(auth.depositOpen, false); assert.equal(auth.walletPreparing, false);
});

test('the selected external wallet signs reviewed transactions while delegated permission remains unavailable', async () => {
  const { app, address } = externalSession();
  const auth = app.render();
  const result = await auth.authorizeTrade('review', 'token');
  assert.ok(result.signedTransaction);
  await assert.rejects(auth.signTradePermission(address, permission), /active wallet/);
  await assert.rejects(auth.addTradeSigner(address, 'signer', 'policy'), /embedded wallet/);
});

test('disconnect during external signing discards the result and preserves the selected portfolio', async () => {
  const { app, address } = externalSession();
  const pending = deferred(); app.setTransactionSigner(() => pending.promise);
  const signing = app.render().authorizeTrade('review', 'token');
  await settle();
  app.walletSdk.wallets = [];
  const disconnected = app.render();
  assert.equal(disconnected.address, address); assert.equal(disconnected.walletConnected, false);
  pending.resolve({ signedTransaction: new Uint8Array(64).fill(7) });
  await assert.rejects(signing, /Nothing was submitted/);
  await assert.rejects(disconnected.authorizeTrade('review', 'token'), /Reconnect/);
});

test('mixed accounts use explicit wallet selection and stale approval callbacks cannot sign', async () => {
  const { app, address } = externalSession();
  app.sdk.user.linkedAccounts.unshift({ type: 'wallet', chainType: 'solana', walletClientType: 'privy', address: permissionAddress });
  const embedded = app.render(); assert.equal(embedded.walletKind, 'embedded');
  embedded.selectWallet(address);
  assert.equal(app.render().walletKind, 'external');
  await assert.rejects(embedded.authorizeTrade('review', 'token'), /Sign in/);
});

test('linking email uses the existing user and does not create another wallet or enable notifications', () => {
  const { app, address } = externalSession();
  let links = 0;
  app.sdk.linkEmail = () => { links++; app.sdk.user = { ...app.sdk.user, email: { address: 'linked@example.test' } }; };
  app.render().linkEmail();
  const linked = app.render();
  assert.equal(links, 1); assert.equal(linked.userId, 'alice');
  assert.equal(linked.email, 'linked@example.test'); assert.equal(linked.address, address);
});
