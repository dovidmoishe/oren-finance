import { buildApiUrl } from "../services/api-client";
import { requestId, workerMessage } from "./private-balance-message";
/**
 * Holds the private account. The key is derived here from the wallet's
 * signature and never leaves: the page gets an address, balances and results,
 * and can only ask for the fixed set of actions in `VaultRequest`.
 */
import {
  SolanaRelayError,
  cashOutSolana,
  closeSolanaAccount,
  openSolanaAccount,
  registerSolanaAccount,
  solanaBalances,
  solanaErrorMessage,
  solanaTxStatus,
  type GloamSolanaAccount,
} from "@gloamtrade/sdk/solana";
import {
  PRIVATE_ACCOUNT_INDEX,
  privateAccountLinkMessage,
  type FromWorker,

  type VaultFailure,
  type VaultRequest,
  type VaultResults,
} from "../services/private-balance/protocol";
import { retryDropped } from "../services/private-balance/retry-dropped";
import { snapshotKey, snapshotStore } from "../services/private-balance/snapshot-store";

const scope = self as unknown as {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
};

let account: GloamSolanaAccount | undefined;
let mainWallet: string | undefined;
let apiOrigin: string | undefined;
let baseUrl: string | undefined;

// ------------------------------------------------------------------ session token

const TOKEN_TTL_MS = 30_000;
let cachedToken: { value: string; at: number } | undefined;
let nextTokenRequest = 1;
const tokenWaiters = new Map<number, (token: string | null) => void>();

async function sessionToken(): Promise<string> {
  if (cachedToken && Date.now() - cachedToken.at < TOKEN_TTL_MS) return cachedToken.value;
  const id = nextTokenRequest++;
  const token = await new Promise<string | null>((resolve) => {
    const timeout = setTimeout(() => {
      tokenWaiters.delete(id);
      resolve(null);
    }, TOKEN_TTL_MS);
    tokenWaiters.set(id, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    scope.postMessage({ needToken: id });
  });
  if (!token) throw new Error("Sign in again to use your private balance.");
  cachedToken = { value: token, at: Date.now() };
  return token;
}

/**
 * The session token goes to the Oren API only. The SDK also downloads the
 * prover's signed policy from a Helius host, which must never receive it.
 */
const apiFetch: typeof fetch = async (input, init) => {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!apiOrigin || new URL(href).origin !== apiOrigin) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set("authorization", `Bearer ${await sessionToken()}`);
  return fetch(input, { ...init, headers, redirect: "error" });
};

// ------------------------------------------------------------------ actions

function opened(): GloamSolanaAccount {
  if (!account) throw new Error("Open your private balance first.");
  return account;
}

function base64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

async function open(request: Extract<VaultRequest, { type: "open" }>): Promise<VaultResults["open"]> {

  const signature = request.signature;
  let used = false;
  try {
    if (account) throw new Error("Your private balance is already open.");
    const api = buildApiUrl("");
    if (api.protocol !== "https:" && !(process.env.NODE_ENV !== "production" &&
        api.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname))) {
      throw new Error("Private balance requires a secure API.");
    }
    const path = api.pathname.replace(/\/+$/, "");
    if (!path.endsWith("/api")) throw new Error("Private balance needs the API under /api.");
    apiOrigin = api.origin;
    baseUrl = api.origin + path.slice(0, -4);
    account = await openSolanaAccount({
      index: PRIVATE_ACCOUNT_INDEX,
      baseUrl,
      fetch: apiFetch,
      // The sealed balance snapshot from the last unlock on this device, so the sync only reads what is new.
      store: snapshotStore(await snapshotKey(baseUrl, request.wallet, PRIVATE_ACCOUNT_INDEX)),
      wallet: {
        address: request.wallet,
        // The SDK checks this is a plain Ed25519 signature by `wallet`, then wipes it.
        async signMessage() {
          if (used) throw new Error("This signature was already used.");
          used = true;
          return signature;
        },
        // Adding money is built and approved through Oren's review path, never signed here.
        async signTransaction() {
          throw new Error("Adding money is approved in Oren.");
        },
      },
    });
    mainWallet = request.wallet;
    return { address: account.address };
  } finally {
    signature.fill(0);
  }
}

async function run(request: VaultRequest): Promise<VaultResults[keyof VaultResults]> {
  switch (request.type) {
    case "warm":
      // The same modules openSolanaAccount imports, so the open that follows finds them loaded.
      await Promise.all([import("@heliuslabs/spr"), import("@heliuslabs/spr/client")]);
      return { warmed: true };
    case "open":
      return open(request);
    case "register":
      await retryDropped(() => registerSolanaAccount(opened()));
      return { registered: true };
    case "linkProof": {
      const current = opened();
      if (!mainWallet) throw new Error("Open your private balance first.");
      // Built here from the account's own state, so the page cannot get an
      // arbitrary message signed by the private account's key.
      const message = privateAccountLinkMessage({
        appId: request.appId,
        userId: request.userId,
        wallet: mainWallet,
        privateAddress: current.address,
        issuedAt: Date.now(),
      });
      const signature = await current._.keypair.sign(new TextEncoder().encode(message));
      return { message, signature: base64(signature) };
    }
    case "balances": {
      const balances = await solanaBalances(opened());
      return { usdc: String(balances.usdc ?? 0) };
    }
    case "cashOut": {
      if (!mainWallet) throw new Error("Open your private balance first.");
      if (!/^[1-9]\d{0,17}$/.test(request.amountAtomic)) throw new Error("Enter an amount above zero.");
      const to = mainWallet;
      const sent = await retryDropped(() =>
        cashOutSolana(opened(), { to, asset: "usdc", amount: BigInt(request.amountAtomic) }),
      );
      return { state: sent.state, signature: sent.signature, blockhash: sent.blockhash };
    }
    case "txStatus": {
      opened();
      const status = await solanaTxStatus(
        { signature: request.signature, blockhash: request.blockhash },
        { baseUrl, fetch: apiFetch },
      );
      return { state: status.state };
    }
    case "close":
      if (account) closeSolanaAccount(account);
      account = undefined;
      mainWallet = undefined;
      apiOrigin = undefined;
      baseUrl = undefined;
      cachedToken = undefined;
      return { closed: true };
  }
}

/**
 * The SDK's plain message, plus the codes and messages of the errors it wraps
 * when it only names a code (for example "WALLET_SYNC"), so a failure can be
 * diagnosed from the screen. Nothing secret is in these: they describe requests.
 */
function describe(error: unknown): string {
  const plain = solanaErrorMessage(error);
  if (!/^[A-Z_]+$/.test(plain.trim())) return plain;
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 6; depth++) {
    const item = current as { code?: unknown; message?: unknown; status?: unknown; details?: unknown; cause?: unknown };
    let details = "";
    try {
      details = item.details && typeof item.details === "object" ? JSON.stringify(item.details).slice(0, 200) : "";
    } catch {
      details = "";
    }
    const text = [item.code, item.status, item.message, details]
      .filter((part) => (typeof part === "string" && part !== "") || typeof part === "number")
      .map(String)
      .filter((part, index, all) => all.indexOf(part) === index)
      .join(" ");
    if (text) parts.push(text.slice(0, 160));
    current = item.cause;
  }
  return parts.join(" ← ") || plain;
}

function failure(request: VaultRequest, error: unknown): VaultFailure {
  const message = describe(error);
  if (request.type !== "cashOut") return { message };
  // A refusal from the relay says whether it may have gone out. Anything else
  // on this path (too little balance, a failed or dropped send) moved nothing.
  return { message, maybeSent: error instanceof SolanaRelayError ? error.maybeSent : false };
}

// One request at a time: the SDK must sync after each send before it builds the next.
let queue: Promise<void> = Promise.resolve();

scope.onmessage = (event) => {
  const parsed = workerMessage.safeParse(event.data);
  if (!parsed.success) {
    const envelope = requestId.safeParse(event.data);
    const signature = envelope.data?.request?.signature;
    if (signature instanceof Uint8Array) signature.fill(0);
    if (envelope.success) scope.postMessage({ id: envelope.data.id, ok: false, error: { message: "Invalid private balance request." } });
    return;
  }
  const message = parsed.data;
  if ("tokenFor" in message) {
    tokenWaiters.get(message.tokenFor)?.(message.token);
    tokenWaiters.delete(message.tokenFor);
    return;
  }
  const { id, request } = message;
  queue = queue.then(async () => {
    try {
      scope.postMessage({ id, ok: true, result: await run(request) });
    } catch (error) {
      scope.postMessage({ id, ok: false, error: failure(request, error) });
    }
  }).catch(() => {
    // Even an unreportable SDK error must leave the next operation runnable.
    try {
      scope.postMessage({ id, ok: false, error: { message: "Private balance request failed.", maybeSent: request.type === "cashOut" } });
    } catch {
      // A disconnected page can no longer receive the failure.
    }
  });
};
