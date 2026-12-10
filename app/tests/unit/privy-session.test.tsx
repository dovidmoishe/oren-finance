import { createRequire } from "node:module";
import { join } from "node:path";
import { act, fireEvent, screen } from "@testing-library/react";
import { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrenAuth } from "@/components/auth/auth-context";
import type { WalletContextState } from "@/components/auth/wallet-context";
import type { WalletModalContextState } from "@/components/auth/wallet-modal-context";
import en from "@/i18n/messages/en.json";
import { queryKeys } from "@/lib/query/keys";
import { PRIVATE_ACCOUNT_MESSAGE } from "@/services/private-balance/protocol";

/**
 * PrivySession with the real wallet resolution, signers and stores. Only the
 * Privy SDK hooks are replaced, by a controllable stand-in whose state the
 * tests change the way Privy would (sign-in, account switch, discovery).
 */
type LinkedAccount = { type: string; chainType: string; walletClientType?: string; address: string };
type SdkUser = { id: string; email?: { address: string }; linkedAccounts: LinkedAccount[] } | null;
type LoginEvent = { user: { id: string }; isNewUser: boolean; wasAlreadyAuthenticated: boolean; loginMethod: string; loginAccount?: LinkedAccount };
type SignedMessage = { signature: Uint8Array };

const sdk = vi.hoisted(() => ({
  privy: {} as {
    ready: boolean;
    authenticated: boolean;
    user: SdkUser;
    logout: () => Promise<void>;
    getAccessToken: () => Promise<string | null>;
    connectWallet: () => void;
  },
  wallets: { ready: true, wallets: [] as Array<{ address: string; standardWallet?: { name: string } }> },
  standard: { ready: true, wallets: [] as unknown[] },
  createWallet: (() => Promise.resolve()) as () => Promise<unknown>,
  signMessage: (input: { wallet: { signMessage: (input: { message: Uint8Array }) => Promise<SignedMessage> }; message: Uint8Array }) => input.wallet.signMessage({ message: input.message }),
  signTransaction: (async () => { throw new Error("unexpected signing"); }) as (input: { wallet: { address: string }; transaction: Uint8Array; chain: string }) => Promise<{ signedTransaction: Uint8Array }>,
  authorizationRequest: { version: 1 } as unknown,
  linkEmail: () => {},
  linkWallet: () => {},
  otpResult: undefined as LoginEvent | undefined,
  otpGate: undefined as Promise<void> | undefined,
  walletLogin: undefined as ((event: LoginEvent) => void) | undefined,
  pathname: "/app",
}));

vi.mock("@privy-io/react-auth", () => ({
  Captcha: () => null,
  usePrivy: () => sdk.privy,
  useLogin: ({ onComplete }: { onComplete: (event: LoginEvent) => void }) => {
    sdk.walletLogin = onComplete;
    return { login() {} };
  },
  useLoginWithEmail: ({ onComplete }: { onComplete: (event: LoginEvent) => void }) => ({
    sendCode: async () => {},
    loginWithCode: async () => {
      if (sdk.otpGate) await sdk.otpGate;
      if (!sdk.otpResult) throw new Error("Invalid code");
      onComplete(sdk.otpResult);
    },
  }),
  useLinkAccount: () => ({ linkEmail: () => sdk.linkEmail(), linkWallet: () => sdk.linkWallet() }),
  useLoginWithOAuth: () => ({ initOAuth: async () => {}, loading: false, state: { status: "initial" as const } }),
  useAuthorizationSignature: () => ({ generateAuthorizationSignature: async () => ({ signature: "request-signature" }) }),
  useSigners: () => ({ addSigners: async () => {}, removeSigners: async () => {} }),
}));
vi.mock("@privy-io/react-auth/solana", () => ({
  useWallets: () => sdk.wallets,
  useStandardWallets: () => sdk.standard,
  useCreateWallet: () => ({ createWallet: () => sdk.createWallet() }),
  useSignMessage: () => ({ signMessage: (input: Parameters<typeof sdk.signMessage>[0]) => sdk.signMessage(input) }),
  useSignTransaction: () => ({ signTransaction: (input: Parameters<typeof sdk.signTransaction>[0]) => sdk.signTransaction(input) }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => sdk.pathname }));
vi.mock("@/services/approval-service", () => ({ getApprovalAuthorizationRequest: async () => sdk.authorizationRequest }));
vi.mock("@/components/auth/personalization-dialog", () => ({
  PersonalizationDialog: ({ onFinish }: { onFinish: () => void }) => <button onClick={onFinish} type="button">Finish personalization</button>,
}));
// jsdom brings its own Uint8Array, while Buffer and @solana/web3.js use Node's;
// their `instanceof Uint8Array` checks then fail. Transactions here are Node's.
vi.stubGlobal("Uint8Array", Object.getPrototypeOf(Buffer.prototype).constructor);
const { PrivySession } = await import("@/components/auth/privy-session");
const { AuthContext } = await import("@/components/auth/auth-context");
const { WalletContext } = await import("@/components/auth/wallet-context");
const { WalletModalContext } = await import("@/components/auth/wallet-modal-context");
const { getQueryClient } = await import("@/lib/query/client");
const { renderWithProviders } = await import("./support/render");

const privyRequire = createRequire(createRequire(join(process.cwd(), "package.json")).resolve("@privy-io/react-auth/solana"));
const { ConnectedStandardSolanaWallet } = privyRequire("@privy-io/js-sdk-core");

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

/** Privy's embedded wallet as Wallet Standard exposes it, signing with the given function. */
class PrivyStandardWallet {
  name = "Privy";
  isPrivyWallet = true;
  accounts = [{ address: "11111111111111111111111111111111", publicKey: new Uint8Array(32), chains: ["solana:mainnet"], features: ["solana:signMessage"] }];
  features: Record<string, unknown>;
  constructor(sign: (input: { message: Uint8Array; address: string }) => Promise<SignedMessage>) {
    class SigningImplementation {
      #sign = sign;
      signMessage(input: { message: Uint8Array; address: string }) { return this.#sign(input); }
    }
    const implementation = new SigningImplementation();
    // Match the installed Privy wrapper: it extracts an unbound class method.
    this.features = {
      "privy:": { privy: { signMessage: implementation.signMessage } },
      "solana:signMessage": {
        version: "1.0.0",
        signMessage: async (...inputs: Array<{ account: { address: string }; message: Uint8Array }>) => {
          const results = [];
          for (const { account, ...input } of inputs) {
            const result = await implementation.signMessage({ ...input, address: account.address });
            results.push({ ...result, signedMessage: input.message });
          }
          return results;
        },
      },
    };
  }
}

const verifiedSignup: LoginEvent = { user: { id: "alice" }, isNewUser: true, wasAlreadyAuthenticated: false, loginMethod: "email" };

/** Mounts the session the way PrivyAuth does, signed in as Alice by default. */
function mountSession(createWallet: () => Promise<unknown>, { deployment = "production", pathname = "/app", onSignedIn }: { deployment?: string; pathname?: string; onSignedIn?: (deposit: boolean) => void } = {}) {
  sdk.privy = {
    ready: true,
    authenticated: true,
    user: { id: "alice", email: { address: "alice@example.test" }, linkedAccounts: [] },
    logout: async () => {},
    getAccessToken: async () => "token",
    connectWallet() {},
  };
  sdk.wallets = { ready: true, wallets: [] };
  sdk.standard = { ready: true, wallets: [] };
  sdk.createWallet = createWallet;
  sdk.pathname = pathname;
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", deployment);
  const seen = {} as { auth: OrenAuth; wallet: WalletContextState; modal: WalletModalContextState };
  function Probe() {
    seen.auth = useContext(AuthContext);
    seen.wallet = useContext(WalletContext)!;
    seen.modal = useContext(WalletModalContext);
    return null;
  }
  const tree = () => <PrivySession onSignedIn={onSignedIn}><Probe /></PrivySession>;
  let view: ReturnType<typeof renderWithProviders> | undefined;
  return {
    /** Renders with the SDK's current state and returns the published auth. */
    render() {
      if (view) view.rerender(tree());
      else view = renderWithProviders(tree());
      return seen.auth;
    },
    auth: () => seen.auth,
    wallet: () => seen.wallet,
    modal: () => seen.modal,
    loginOpen: () => seen.modal.visible,
    onboarding: () => screen.queryByRole("button", { name: "Finish personalization" }),
    finishOnboarding() {
      fireEvent.click(screen.getByRole("button", { name: "Finish personalization" }));
    },
  };
}

/** Enters an email and a code in the visible sign-in form; Privy then completes with `result`. */
async function submitOtp(result?: LoginEvent) {
  sdk.otpResult = result;
  const email = screen.queryByLabelText(en.auth.emailLabel);
  if (email) {
    fireEvent.change(email, { target: { value: "alice@example.test" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: en.auth.continue })); });
  }
  fireEvent.change(screen.getByLabelText(en.auth.codeLabel), { target: { value: "123456" } });
  // Privy may hold the verification open (see `otpGate`), so only the click is inside act.
  act(() => { fireEvent.click(screen.getByRole("button", { name: en.auth.verify })); });
  await settle();
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  sdk.otpResult = undefined;
  sdk.otpGate = undefined;
  sdk.authorizationRequest = { version: 1 };
  sdk.signTransaction = async () => { throw new Error("unexpected signing"); };
  sdk.signMessage = (input) => input.wallet.signMessage({ message: input.message });
  sdk.linkEmail = () => {};
  sdk.linkWallet = () => {};
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the /login page", () => {
  it("verifies inline and carries the first deposit into the app after personalization", async () => {
    const redirects: boolean[] = [];
    let creations = 0;
    const app = mountSession(async () => { creations++; }, { deployment: "preview", pathname: "/login", onSignedIn: (deposit) => redirects.push(deposit) });
    sdk.privy.authenticated = false;
    app.render();
    expect(app.loginOpen()).toBe(false);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Log in or sign up");
    await submitOtp(verifiedSignup);
    sdk.privy.authenticated = true;
    app.render();
    await settle();
    expect(redirects).toEqual([]);
    act(() => app.finishOnboarding());
    await settle();
    expect(redirects).toEqual([true]);
    expect(creations).toBe(0);
  });

  it("waits for login completion even when Privy reports the session first", async () => {
    const redirects: boolean[] = [];
    const app = mountSession(async () => {}, { deployment: "preview", pathname: "/login", onSignedIn: (deposit) => redirects.push(deposit) });
    sdk.privy.authenticated = false;
    app.render();
    const gate = deferred<void>();
    sdk.otpGate = gate.promise;
    // The code is submitted; Privy has not completed the login yet.
    await submitOtp(verifiedSignup);
    sdk.privy.authenticated = true;
    app.render();
    await settle();
    expect(redirects).toEqual([]);
    gate.resolve();
    await settle();
    app.render();
    await settle();
    expect(redirects).toEqual([]);
    expect(app.onboarding()).toBeInTheDocument();
    act(() => app.finishOnboarding());
    await settle();
    expect(redirects).toEqual([true]);
  });

  it("takes an existing session straight to the app", async () => {
    const redirects: boolean[] = [];
    const app = mountSession(async () => {}, { pathname: "/login", onSignedIn: (deposit) => redirects.push(deposit) });
    app.render();
    await settle();
    expect(redirects).toEqual([false]);
  });
});

describe("a new account", () => {
  it("opens personalization before deposit in preview, even while the wallet is preparing", async () => {
    const wallet = deferred<void>();
    const app = mountSession(() => wallet.promise, { deployment: "preview" });
    sdk.privy.authenticated = false;
    app.render();
    act(() => app.auth().open());
    expect(app.loginOpen()).toBe(true);
    expect(screen.getByRole("dialog", { name: en.auth.title })).toBeInTheDocument();
    expect(app.onboarding()).not.toBeInTheDocument();

    await submitOtp();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.auth.codeInvalid);
    expect(app.auth().depositOpen).toBe(false);
    expect(app.loginOpen()).toBe(true);
    expect(app.onboarding()).not.toBeInTheDocument();

    await submitOtp(verifiedSignup);
    sdk.privy.authenticated = true;
    expect(app.render().depositOpen).toBe(false);
    expect(app.loginOpen()).toBe(false);
    expect(app.onboarding()).toBeInTheDocument();
    act(() => app.auth().openDeposit());
    expect(app.auth().depositOpen).toBe(false);
    act(() => app.finishOnboarding());
    expect(app.auth().depositOpen).toBe(true);
    expect(app.onboarding()).not.toBeInTheDocument();
    act(() => app.auth().closeDeposit());
    expect(app.auth().depositOpen).toBe(false);
  });

  it.each([
    ["a restored session", { deployment: "preview" }, { ...verifiedSignup, wasAlreadyAuthenticated: true }],
    ["a returning user", { deployment: "preview" }, { ...verifiedSignup, isNewUser: false }],
    ["MCP signup", { deployment: "preview", pathname: "/connect/mcp" }, verifiedSignup],
  ])("never shows personalization for %s", async (_name, options, event) => {
    const app = mountSession(async () => {}, options);
    sdk.privy.authenticated = false;
    app.render();
    act(() => app.auth().open());
    await submitOtp(event);
    sdk.privy.authenticated = true;
    app.render();
    expect(app.onboarding()).not.toBeInTheDocument();
  });

  it("drops personalization and its queued deposit when the account changes", async () => {
    const app = mountSession(async () => {}, { deployment: "preview" });
    sdk.privy.authenticated = false;
    app.render();
    act(() => app.auth().open());
    await submitOtp(verifiedSignup);
    sdk.privy.authenticated = true;
    app.render();
    expect(app.onboarding()).toBeInTheDocument();
    sdk.privy.user = { id: "bob", email: { address: "bob@example.test" }, linkedAccounts: [] };
    app.render();
    expect(app.onboarding()).not.toBeInTheDocument();
    expect(app.auth().depositOpen).toBe(false);
  });

  it("opens deposit in place after email signup, and it can be closed and reopened", async () => {
    const app = mountSession(async () => {});
    sdk.privy.authenticated = false;
    app.render();
    act(() => app.auth().open());
    await submitOtp(verifiedSignup);
    sdk.privy.authenticated = true;
    expect(app.render().depositOpen).toBe(true);
    act(() => app.auth().closeDeposit());
    expect(app.auth().depositOpen).toBe(false);
    act(() => app.auth().openDeposit());
    expect(app.auth().depositOpen).toBe(true);
  });
});

const permission = 'Oren chat trading permission\n{"action":"prepare"}';
const permissionAddress = "11111111111111111111111111111111";
const embedded = (address = permissionAddress): LinkedAccount => ({ type: "wallet", chainType: "solana", walletClientType: "privy", address });

function permissionSession() {
  const app = mountSession(async () => { throw new Error("must not create another wallet"); });
  sdk.privy.user!.linkedAccounts = [embedded()];
  return app;
}

describe("trade permission signing", () => {
  it("restores the exact embedded account before connected-wallet discovery", async () => {
    const app = permissionSession();
    sdk.wallets.ready = false;
    let calls = 0;
    sdk.standard.wallets = [new PrivyStandardWallet(async ({ address, message }) => {
      calls++;
      expect(address).toBe(permissionAddress);
      expect(new TextDecoder().decode(message)).toBe(permission);
      return { signature: new Uint8Array([1, 2, 3]) };
    })];
    await expect(app.render().signTradePermission(permissionAddress, permission)).resolves.toBe("AQID");
    expect(calls).toBe(1);
  });

  it("keeps Privy's private signer receiver through the installed connected-wallet class", async () => {
    const app = permissionSession();
    let calls = 0;
    const standard = new PrivyStandardWallet(async () => { calls++; return { signature: new Uint8Array([1, 2, 3]) }; });
    const privyFeature = standard.features["privy:"] as { privy: { signMessage: (input: unknown) => unknown } };
    expect(() => privyFeature.privy.signMessage({ message: new Uint8Array([1]), address: permissionAddress })).toThrow(/private/i);
    sdk.wallets.wallets = [new ConnectedStandardSolanaWallet({ wallet: standard, account: standard.accounts[0] })];
    await expect(app.render().signTradePermission(permissionAddress, permission)).resolves.toBe("AQID");
    expect(calls).toBe(1);
  });

  it("is not blocked by legacy readiness when the SDK lists no accounts", async () => {
    const app = permissionSession();
    sdk.wallets.ready = false;
    let calls = 0;
    const standard = new PrivyStandardWallet(async ({ address }) => {
      calls++;
      expect(address).toBe(permissionAddress);
      return { signature: new Uint8Array([1, 2, 3]) };
    });
    const feature = standard.features["solana:signMessage"] as { signMessage: (input: { account: { address: string; publicKey: Uint8Array } }) => Promise<unknown> };
    const native = feature.signMessage;
    feature.signMessage = (input) => {
      expect(input.account.address).toBe(permissionAddress);
      expect(input.account.publicKey).toHaveLength(32);
      return native(input);
    };
    standard.accounts = [];
    sdk.standard.wallets = [standard];
    await expect(app.render().signTradePermission(permissionAddress, permission)).resolves.toBe("AQID");
    expect(calls).toBe(1);
  });

  it("does not sign with a standard wallet that lacks the exact owned account", async () => {
    const app = permissionSession();
    const standard = new PrivyStandardWallet(async () => { throw new Error("must not sign another account"); });
    standard.accounts = [{ ...standard.accounts[0], address: "other-address" }];
    sdk.standard.wallets = [standard];
    await expect(app.render().signTradePermission(permissionAddress, permission)).rejects.toThrow(/still restoring/);
  });

  it("refuses another wallet or an unrelated message before reaching Privy", async () => {
    const app = permissionSession();
    sdk.standard.wallets = [new PrivyStandardWallet(async () => { throw new Error("must not reach Privy"); })];
    const auth = app.render();
    await expect(auth.signTradePermission("other-wallet", permission)).rejects.toThrow(/active wallet/);
    await expect(auth.signTradePermission(permissionAddress, "other message")).rejects.toThrow(/active wallet/);
  });

  it("reports restoration instead of opening an external wallet", async () => {
    const app = permissionSession();
    sdk.standard.wallets = [{ name: "external", features: { "privy:": { privy: { signMessage: () => { throw new Error("must not reach external wallet"); } } } } }];
    await expect(app.render().signTradePermission(permissionAddress, permission)).rejects.toThrow(/still restoring/);
  });

  it("never falls back to a second prompt after the connected wallet rejects", async () => {
    const app = permissionSession();
    sdk.wallets.wallets = [{ address: permissionAddress }];
    sdk.signMessage = async () => { throw new Error("user rejected"); };
    sdk.standard.wallets = [new PrivyStandardWallet(async () => { throw new Error("must not retry"); })];
    await expect(app.render().signTradePermission(permissionAddress, permission)).rejects.toThrow(/user rejected/);
  });

  it("discards a late signature after an account change", async () => {
    const app = permissionSession();
    const pending = deferred<SignedMessage>();
    sdk.standard.wallets = [new PrivyStandardWallet(() => pending.promise)];
    const result = app.render().signTradePermission(permissionAddress, permission);
    sdk.privy.user = { id: "bob", linkedAccounts: [] };
    app.render();
    pending.resolve({ signature: new Uint8Array([1, 2, 3]) });
    await expect(result).rejects.toThrow(/wallet changed/);
  });

  it("refuses a stale callback after switching the selected wallet", async () => {
    const app = permissionSession();
    const second = "SysvarRent111111111111111111111111111111111";
    sdk.privy.user!.linkedAccounts.push(embedded(second));
    sdk.standard.wallets = [new PrivyStandardWallet(async () => { throw new Error("must not sign stale account"); })];
    const auth = app.render();
    act(() => auth.selectWallet(second));
    expect(app.auth().address).toBe(second);
    await expect(auth.signTradePermission(permissionAddress, permission)).rejects.toThrow(/active wallet/);
  });

  it("discards a late signature after sign-out", async () => {
    const app = permissionSession();
    const pending = deferred<SignedMessage>();
    sdk.standard.wallets = [new PrivyStandardWallet(() => pending.promise)];
    const result = app.render().signTradePermission(permissionAddress, permission);
    sdk.privy.authenticated = false;
    sdk.privy.user = null;
    app.render();
    pending.resolve({ signature: new Uint8Array([1, 2, 3]) });
    await expect(result).rejects.toThrow(/wallet changed/);
  });
});

describe("opening a private balance", () => {
  it("signs only the fixed account message with the active wallet", async () => {
    const app = permissionSession();
    const signature = Uint8Array.from({ length: 64 }, (_, index) => index);
    let calls = 0;
    sdk.standard.wallets = [new PrivyStandardWallet(async ({ address, message }) => {
      calls++;
      expect(address).toBe(permissionAddress);
      expect(new TextDecoder().decode(message)).toBe(PRIVATE_ACCOUNT_MESSAGE);
      return { signature };
    })];
    const auth = app.render();
    expect(Array.from(await auth.signPrivateAccountMessage(permissionAddress))).toEqual(Array.from(signature));
    expect(calls).toBe(1);
    // The method takes a wallet and nothing else: a caller cannot choose the text.
    expect(auth.signPrivateAccountMessage.length).toBe(1);
  });

  it("refuses another wallet and a signature that is not 64 bytes", async () => {
    const app = permissionSession();
    let calls = 0;
    sdk.standard.wallets = [new PrivyStandardWallet(async () => { calls++; return { signature: new Uint8Array([1, 2, 3]) }; })];
    const auth = app.render();
    await expect(auth.signPrivateAccountMessage("other-wallet")).rejects.toThrow(/active wallet/);
    expect(calls).toBe(0);
    await expect(auth.signPrivateAccountMessage(permissionAddress)).rejects.toThrow(/can't open a private balance/);
  });

  it("wipes and discards a signature that arrives after an account change", async () => {
    const app = permissionSession();
    const pending = deferred<SignedMessage>();
    sdk.standard.wallets = [new PrivyStandardWallet(() => pending.promise)];
    const result = app.render().signPrivateAccountMessage(permissionAddress);
    sdk.privy.user = { ...sdk.privy.user!, id: "bob" };
    app.render();
    const signature = new Uint8Array(64).fill(7);
    pending.resolve({ signature });
    await expect(result).rejects.toThrow(/wallet changed/i);
    expect(signature.every((byte) => byte === 0)).toBe(true);
  });
});

describe("wallet restoration", () => {
  it("keeps an owned wallet, and its cached data, while SDK discovery refreshes", async () => {
    const app = mountSession(async () => { throw new Error("must not recreate an existing wallet"); });
    sdk.privy.user!.linkedAccounts = [embedded()];
    sdk.wallets.wallets = [{ address: permissionAddress, standardWallet: { name: "Privy" } }];
    expect(app.render().address).toBe(permissionAddress);
    const cached = queryKeys.wallet.portfolio(permissionAddress);
    getQueryClient().setQueryData(cached, { cached: true });
    sdk.wallets = { ready: false, wallets: sdk.wallets.wallets };
    const auth = app.render();
    expect(auth.address).toBe(permissionAddress);
    expect(auth.ready).toBe(true);
    expect(app.wallet()).toMatchObject({ connected: true, connecting: false, signTransaction: undefined });
    await expect(app.wallet().sendTransaction({} as never, {} as never)).rejects.toThrow(/Review and confirm/);
    expect(getQueryClient().getQueryData(cached)).toEqual({ cached: true });
    sdk.privy.user = { id: "bob", email: { address: "bob@example.test" }, linkedAccounts: [] };
    expect(app.render().address).toBeUndefined();
    expect(app.wallet().connected).toBe(false);
    // Another account's cached wallet data is gone.
    expect(getQueryClient().getQueryData(cached)).toBeUndefined();
  });

  it("treats a trade's connect request during restoration as recovery, never account linking", async () => {
    let links = 0;
    let creations = 0;
    const app = mountSession(async () => { creations++; });
    sdk.linkWallet = () => { links++; };
    sdk.privy.user!.linkedAccounts = [embedded()];
    sdk.wallets.ready = false;
    app.render();
    act(() => app.modal().setVisible(true));
    expect(links).toBe(0);
    expect(creations).toBe(0);
    expect(app.auth().depositOpen).toBe(false);
    expect(app.loginOpen()).toBe(false);
    sdk.wallets = { ready: true, wallets: [{ address: permissionAddress, standardWallet: { name: "Privy" } }] };
    expect(app.render().address).toBe(permissionAddress);
    act(() => app.modal().setVisible(true));
    expect(links).toBe(0);
    expect(creations).toBe(0);
  });

  it("opens sign-in for a signed-out trade connect request without linking a wallet", () => {
    let links = 0;
    const app = mountSession(async () => {});
    sdk.linkWallet = () => { links++; };
    sdk.privy.user = null;
    sdk.privy.authenticated = false;
    app.render();
    act(() => app.modal().setVisible(true));
    expect(app.auth().authenticated).toBe(false);
    expect(app.loginOpen()).toBe(true);
    expect(screen.getByRole("dialog", { name: en.auth.title })).toBeInTheDocument();
    expect(links).toBe(0);
  });

  it("closes the sign-in dialog from its Close button", () => {
    const app = mountSession(async () => {});
    sdk.privy.user = null;
    sdk.privy.authenticated = false;
    app.render();
    act(() => app.auth().open());
    fireEvent.click(screen.getByRole("button", { name: en.auth.closeLabel }));
    expect(app.loginOpen()).toBe(false);
  });

  it("restores the authenticated embedded address for server trading without browser discovery", () => {
    let creations = 0;
    const app = mountSession(async () => { creations++; });
    sdk.privy.user!.linkedAccounts = [embedded()];
    sdk.wallets.ready = false;
    const restored = app.render();
    expect(restored).toMatchObject({ ready: true, address: permissionAddress, walletPreparing: false });
    expect(app.wallet().publicKey?.toBase58()).toBe(permissionAddress);
    expect(app.wallet().connected).toBe(true);
    sdk.wallets = { ready: true, wallets: [{ address: permissionAddress, standardWallet: { name: "Privy" } }] };
    expect(app.render().address).toBe(permissionAddress);
    expect(creations).toBe(0);
    sdk.privy.user = { id: "bob", email: { address: "bob@example.test" }, linkedAccounts: [] };
    sdk.privy.ready = false;
    expect(app.render().address).toBeUndefined();
    expect(app.wallet().connected).toBe(false);
  });

  it("is ready when signed out, without discovery, and ignores stale wallet objects", () => {
    const app = mountSession(async () => { throw new Error("must not create while signed out"); });
    sdk.privy.authenticated = false;
    sdk.privy.user = null;
    sdk.wallets = { ready: false, wallets: [{ address: permissionAddress, standardWallet: { name: "Privy" } }] };
    expect(app.render()).toMatchObject({ ready: true, authenticated: false });
    expect(app.auth().address).toBeUndefined();
  });

  it("selects an external wallet and skips automatic embedded setup", () => {
    let creations = 0;
    const app = mountSession(async () => { creations++; });
    sdk.privy.user!.linkedAccounts = [{ type: "wallet", chainType: "solana", walletClientType: "phantom", address: permissionAddress }];
    sdk.wallets.ready = false;
    expect(app.render()).toMatchObject({ address: permissionAddress, walletKind: "external", walletConnected: false });
    expect(creations).toBe(0);
  });
});

describe("embedded wallet setup", () => {
  it("asks an X-only account for an email instead of preparing a wallet, then creates it once linked", async () => {
    let calls = 0;
    const app = mountSession(async () => { calls++; });
    sdk.privy.user = { id: "alice", linkedAccounts: [{ type: "twitter_oauth", chainType: "", address: "" }] };
    expect(app.render()).toMatchObject({ authenticated: true, address: undefined, walletPreparing: false, walletNeedsEmail: true });
    await settle();
    expect(calls).toBe(0);

    // Privy reports the linked email on a new user object; the automatic setup then runs.
    sdk.privy.user = { ...sdk.privy.user, email: { address: "alice@example.test" } };
    expect(app.render()).toMatchObject({ walletNeedsEmail: false });
    await settle();
    expect(calls).toBe(1);
  });

  it("creates one wallet despite rerenders and a simultaneous retry", async () => {
    const pending = deferred<void>();
    let calls = 0;
    const app = mountSession(() => { calls++; return pending.promise; });
    app.render();
    expect(calls).toBe(1);
    const auth = app.render();
    expect(auth).toMatchObject({ authenticated: true, walletPreparing: true, busy: true });
    await act(() => auth.createWallet());
    app.render();
    expect(calls).toBe(1);
    pending.resolve();
    await settle();
    app.render();
    app.render();
    expect(calls).toBe(1);
    expect(app.auth().busy).toBe(false);
  });

  it("stops retrying after a failure until recovery is asked for", async () => {
    let calls = 0;
    const app = mountSession(async () => { calls++; throw new Error("network"); });
    app.render();
    await settle();
    const auth = app.render();
    expect(auth.error).toMatch(/retry/i);
    app.render();
    await settle();
    expect(calls).toBe(1);
    await act(() => auth.createWallet());
    expect(calls).toBe(2);
  });

  it("does not create a wallet for an existing embedded wallet or an unrestored session", () => {
    let calls = 0;
    const app = mountSession(async () => { calls++; });
    sdk.privy.user!.linkedAccounts = [embedded()];
    app.render();
    expect(calls).toBe(0);
    sdk.privy.user = { id: "bob", email: { address: "bob@example.test" }, linkedAccounts: [] };
    sdk.wallets.ready = false;
    sdk.privy.ready = false;
    app.render();
    expect(calls).toBe(0);
    sdk.privy.ready = true;
    app.render();
    expect(calls).toBe(1);
  });

  it("keeps a previous user's late failure off the next account", async () => {
    const old = deferred<void>();
    const next = deferred<void>();
    let calls = 0;
    const app = mountSession(() => (++calls === 1 ? old.promise : next.promise));
    app.render();
    sdk.privy.user = { id: "bob", email: { address: "bob@example.test" }, linkedAccounts: [] };
    app.render();
    expect(calls).toBe(2);
    old.reject(new Error("old failure"));
    await settle();
    expect(app.render()).toMatchObject({ error: undefined, busy: true });
    next.resolve();
    await settle();
    expect(app.render().busy).toBe(false);
  });

  it("renders a signed-out session safely without creating wallets", () => {
    let calls = 0;
    const app = mountSession(async () => { calls++; });
    sdk.privy.user = null;
    sdk.privy.authenticated = false;
    expect(app.render()).toMatchObject({ authenticated: false, error: undefined });
    expect(calls).toBe(0);
  });

  it("keeps sign-out available while setup is pending, and ignores its late failure", async () => {
    const pending = deferred<void>();
    const app = mountSession(() => pending.promise);
    let loggedOut = false;
    sdk.privy.logout = async () => { loggedOut = true; };
    app.render();
    await act(() => app.auth().signOut());
    expect(loggedOut).toBe(true);
    sdk.privy.authenticated = false;
    sdk.privy.user = null;
    app.render();
    pending.reject(new Error("late failure"));
    await settle();
    expect(app.render().error).toBeUndefined();
  });
});

function externalSession() {
  const owner = Keypair.generate();
  const address = owner.publicKey.toBase58();
  const app = mountSession(async () => { throw new Error("wallet login must not create an embedded wallet"); });
  sdk.privy.user = { id: "alice", linkedAccounts: [{ type: "wallet", chainType: "solana", walletClientType: "phantom", address }] };
  sdk.wallets.wallets = [{ address, standardWallet: { name: "Phantom" } }];
  const transaction = new VersionedTransaction(new TransactionMessage({
    payerKey: owner.publicKey,
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
    instructions: [SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1 })],
  }).compileToV0Message());
  sdk.authorizationRequest = {
    signingMode: "external", approvalId: "review", wallet: address, network: "mainnet",
    transaction: Buffer.from(transaction.serialize()).toString("base64"),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  sdk.signTransaction = async ({ wallet, transaction: bytes, chain }) => {
    expect(wallet.address).toBe(address);
    expect(chain).toBe("solana:mainnet");
    const signed = VersionedTransaction.deserialize(bytes);
    signed.sign([owner]);
    return { signedTransaction: signed.serialize() };
  };
  return { app, address };
}

describe("an external wallet account", () => {
  it("selects the login wallet on wallet-only signup, without email, deposit or embedded creation", () => {
    const { app, address } = externalSession();
    app.render();
    act(() => sdk.walletLogin!({ user: sdk.privy.user!, isNewUser: true, wasAlreadyAuthenticated: false, loginMethod: "wallet", loginAccount: sdk.privy.user!.linkedAccounts[0] }));
    const auth = app.render();
    expect(auth).toMatchObject({ userId: "alice", email: undefined, address, walletKind: "external", depositOpen: false, walletPreparing: false });
  });

  it("signs reviewed transactions while delegated permission stays unavailable", async () => {
    const { app, address } = externalSession();
    const auth = app.render();
    const result = await auth.authorizeTrade("review", "token");
    expect(result).toHaveProperty("signedTransaction");
    await expect(auth.signTradePermission(address, permission)).rejects.toThrow(/active wallet/);
    await expect(auth.addTradeSigner(address, "signer", "policy")).rejects.toThrow(/embedded wallet/);
  });

  it("discards a signature when the wallet disconnects mid-signing, keeping the selected portfolio", async () => {
    const { app, address } = externalSession();
    const pending = deferred<{ signedTransaction: Uint8Array }>();
    sdk.signTransaction = () => pending.promise;
    const signing = app.render().authorizeTrade("review", "token");
    await settle();
    sdk.wallets = { ready: true, wallets: [] };
    const disconnected = app.render();
    expect(disconnected).toMatchObject({ address, walletConnected: false });
    pending.resolve({ signedTransaction: new Uint8Array(64).fill(7) });
    await expect(signing).rejects.toThrow(/Nothing was submitted/);
    await expect(disconnected.authorizeTrade("review", "token")).rejects.toThrow(/Reconnect/);
  });

  it("uses explicit selection on mixed accounts, and a stale approval callback cannot sign", async () => {
    const { app, address } = externalSession();
    sdk.privy.user!.linkedAccounts.unshift(embedded());
    const embeddedAuth = app.render();
    expect(embeddedAuth.walletKind).toBe("embedded");
    act(() => embeddedAuth.selectWallet(address));
    expect(app.auth().walletKind).toBe("external");
    await expect(embeddedAuth.authorizeTrade("review", "token")).rejects.toThrow(/Sign in/);
  });

  it("links an email to the same user without creating a wallet", () => {
    const { app, address } = externalSession();
    let links = 0;
    sdk.linkEmail = () => {
      links++;
      sdk.privy.user = { ...sdk.privy.user!, email: { address: "linked@example.test" } };
    };
    app.render();
    act(() => app.auth().linkEmail());
    const linked = app.render();
    expect(links).toBe(1);
    expect(linked).toMatchObject({ userId: "alice", email: "linked@example.test", address });
  });
});
