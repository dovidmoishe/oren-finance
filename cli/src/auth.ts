import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import {
  auth,
  type AuthProvider,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client';
import { MCP_URL, SCOPES } from './config.ts';
import { printable } from './format.ts';
import { openUrl } from './open-url.ts';
import { type Credentials, loadCredentials, saveCredentials, withCredentialsLock } from './store.ts';

export class SignInRequiredError extends Error {
  constructor() {
    super('Your Oren session ended. Sign in again to continue.');
  }
}

/** Keeps the OAuth client and tokens in the user's config folder. */
export class FileOAuthProvider implements OAuthClientProvider {
  private credentials: Credentials = loadCredentials();
  private verifier = '';
  private readonly expectedState = randomBytes(16).toString('base64url');
  private readonly redirect?: string;
  private readonly onAuthorizationUrl?: (url: URL) => void | Promise<void>;

  constructor(redirect?: string, onAuthorizationUrl?: (url: URL) => void | Promise<void>) {
    this.redirect = redirect;
    this.onAuthorizationUrl = onAuthorizationUrl;
  }

  get redirectUrl(): string | undefined {
    return this.redirect ?? this.credentials.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Oren Terminal',
      redirect_uris: this.redirectUrl ? [this.redirectUrl] : [],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPES,
    };
  }

  state(): string {
    return this.expectedState;
  }

  clientInformation(): StoredOAuthClientInformation | undefined {
    return this.credentials.client;
  }



  saveClientInformation(client: StoredOAuthClientInformation): void {
    this.credentials = { ...this.credentials, client, redirect: this.redirectUrl };
    saveCredentials(this.credentials);
  }

  tokens(): StoredOAuthTokens | undefined {
    return this.credentials.tokens;
  }

  saveTokens(tokens: StoredOAuthTokens): void {
    this.credentials = { ...this.credentials, tokens };
    saveCredentials(this.credentials);
  }

  async redirectToAuthorization(url: URL): Promise<void> {
    if (!this.onAuthorizationUrl) throw new SignInRequiredError();
    await this.onAuthorizationUrl(url);
  }

  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }

  codeVerifier(): string {
    return this.verifier;
  }

  /** Starts over with a new client registration for a new callback address. */
  forget(): void {
    this.credentials = { api: this.credentials.api };
  }
}

let refreshing: Promise<void> | undefined;

/**
 * Gets a new access token after `stale` was refused. One refresh at a time in this process, and
 * across processes through the credentials lock; a token another process already refreshed is
 * used as it is. Throws SignInRequiredError when only a new browser sign-in will do.
 */
export function refreshSession(stale: string | undefined): Promise<void> {
  refreshing ??= withCredentialsLock(async () => {
    const saved = loadCredentials().tokens;
    if (saved?.access_token && saved.access_token !== stale) return;
    if (!saved?.refresh_token) throw new SignInRequiredError();
    if ((await auth(new FileOAuthProvider(), { serverUrl: MCP_URL, scope: SCOPES })) !== 'AUTHORIZED')
      throw new SignInRequiredError();
  }).finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

/** The saved session, for requests to Oren: the current token, and one refresh on a 401. */
export function sessionAuth(): AuthProvider & { current(): string | undefined } {
  let last: string | undefined;
  const current = () => (last = loadCredentials().tokens?.access_token);
  return {
    current,
    token: async () => current(),
    onUnauthorized: () => refreshSession(last),
  };
}

export function signedIn(): boolean {
  const { tokens } = loadCredentials();
  return Boolean(tokens?.refresh_token ?? tokens?.access_token);
}

/**
 * Signs in through the browser: Oren's consent page, then a code sent back to a one-time
 * callback on 127.0.0.1. The terminal gets read, prepare and agent access, never execute. `onUrl` gets the
 * consent page once it's ready; aborting `signal` stops waiting for the browser.
 */
export async function login(onUrl: (url: string) => void | Promise<void>, signal?: AbortSignal): Promise<void> {
  const callbackId = randomBytes(12).toString('base64url');
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  // Oren recognises this path as the Oren Terminal, the only app allowed to use its agent.
  const callbackPath = `/oren-terminal/callback/${callbackId}`;
  const redirect = `http://127.0.0.1:${port}${callbackPath}`;
  try {
    const provider = new FileOAuthProvider(redirect, (url) => onUrl(url.href));
    provider.forget();
    const callback = waitForCallback(server, callbackPath, provider.state(), signal);
    callback.catch(() => {});
    const started = await auth(provider, { serverUrl: MCP_URL, scope: SCOPES });
    if (started === 'AUTHORIZED') return;
    const { code, iss } = await callback;
    const finished = await auth(provider, {
      serverUrl: MCP_URL,
      scope: SCOPES,
      authorizationCode: code,
      iss,
    });
    if (finished !== 'AUTHORIZED') throw new Error('Oren did not finish signing you in.');
  } finally {
    server.close();
  }
}

/** The plain sign-in for `oren login`, outside the app. */
export function loginFromShell(): Promise<void> {
  return login(async (url) => {
    console.log('Opening Oren in your browser to connect this terminal.');
    console.log(`If it doesn't open, visit:\n\n  ${printable(url)}\n`);
    await openUrl(url);
  });
}

function waitForCallback(
  server: Server,
  path: string,
  state: string,
  signal?: AbortSignal,
): Promise<{ code: string; iss?: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Sign-in timed out after 5 minutes.')), 5 * 60_000);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('Sign-in canceled.'));
      },
      { once: true },
    );
    server.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== path) {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      const ok = Boolean(code) && url.searchParams.get('state') === state;
      res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page(ok ? 'Terminal connected' : 'Sign-in did not finish', ok
        ? 'You can close this tab and go back to your terminal.'
        : 'Go back to your terminal and run oren login again.'));
      clearTimeout(timer);
      if (ok) resolve({ code: code!, iss: url.searchParams.get('iss') ?? undefined });
      else reject(new Error(error ? `Sign-in was declined (${error}).` : 'The sign-in response did not match.'));
    });
  });
}

function page(title: string, body: string): string {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font:16px/1.5 ui-sans-serif,system-ui;background:#fefbf5;color:#13100c;display:grid;place-items:center;height:100vh;margin:0">
<main style="text-align:center"><h1 style="font-weight:600;margin:0 0 8px">${title}</h1><p style="color:#746c62;margin:0">${body}</p></main>`;
}
