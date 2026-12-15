import { fairWidgetUrl } from "./fairwidget";

const isDev = process.env.NODE_ENV !== "production";

/** Origin of NEXT_PUBLIC_OREN_API_URL; previews use a relative path, already covered by 'self'. */
function apiOrigin(): string | undefined {
  const configured = process.env.NEXT_PUBLIC_OREN_API_URL ?? (isDev ? "http://localhost:3000/api" : undefined);
  if (!configured || configured.startsWith("/")) return undefined;
  try {
    return new URL(configured).origin;
  } catch {
    return undefined;
  }
}

// Privy hosts follow https://docs.privy.io/security/implementation-guide/content-security-policy.
// WalletConnect relay/verify and Coinbase Wallet hosts are left out because privy-auth.tsx disables
// WalletConnect; injected Solana wallets remain supported. Privy still reads the wallet list.
// Retest after every Privy SDK upgrade.
const privy = ["https://auth.privy.io"];
const privyConnect = [...privy, "https://explorer-api.walletconnect.com"];
const turnstile = "https://challenges.cloudflare.com";
const rpc = [
  "https://*.rpc.privy.systems",
  "https://api.mainnet-beta.solana.com",
  "https://api.devnet.solana.com",
  "wss://api.mainnet-beta.solana.com",
  "wss://api.devnet.solana.com",
  "https://solana-mainnet.g.alchemy.com",
  "https://solana-devnet.g.alchemy.com",
  "wss://solana-mainnet.g.alchemy.com",
  "wss://solana-devnet.g.alchemy.com",
  "https://api.jup.ag",
];

// Private balance: the Rings SDK downloads the prover enclave's signed policy
// from this Helius host and checks it against pinned keys. Its Poseidon hasher
// is WebAssembly, which needs 'wasm-unsafe-eval' (compiling WASM only, not eval).
const privateBalance = ["https://d3gbdb0egjwcw9.cloudfront.net"];

export const contentSecurityPolicy = (nonce?: string) => [
  ["default-src", "'self'"],
  ["script-src", "'self'", ...(nonce ? [`'nonce-${nonce}'`] : []), "'wasm-unsafe-eval'", turnstile, ...(isDev ? ["'unsafe-eval'"] : [])],
  ["style-src", "'self'", "'unsafe-inline'"],
  ["img-src", "'self'", "data:", "blob:", "https:"],
  ["font-src", "'self'", "data:"],
  ["media-src", "'self'", "blob:"],
  ["connect-src", "'self'", ...[apiOrigin()].filter((origin): origin is string => Boolean(origin)), ...privyConnect, ...rpc, ...privateBalance, ...(isDev ? ["ws:"] : [])],
  ["frame-src", ...privy, turnstile, fairWidgetUrl],
  ["child-src", ...privy],
  ["worker-src", "'self'", "blob:"],
  ["manifest-src", "'self'"],
  ["object-src", "'none'"],
  ["base-uri", "'self'"],
  ["form-action", "'self'"],
  ["frame-ancestors", "'none'"],
]
  .map((directive) => directive.join(" "))
  .join("; ");
