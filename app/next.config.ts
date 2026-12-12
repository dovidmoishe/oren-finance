import { existsSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const isDev = process.env.NODE_ENV !== "production";
const devApiProxyUrl = isDev ? process.env.OREN_DEV_API_PROXY_URL?.replace(/\/+$/, "") : undefined;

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

const contentSecurityPolicy = [
  ["default-src", "'self'"],
  ["script-src", "'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", turnstile, ...(isDev ? ["'unsafe-eval'"] : [])],
  ["style-src", "'self'", "'unsafe-inline'"],
  ["img-src", "'self'", "data:", "blob:", "https:"],
  ["font-src", "'self'", "data:"],
  ["media-src", "'self'", "blob:"],
  ["connect-src", "'self'", ...[apiOrigin()].filter((origin): origin is string => Boolean(origin)), ...privyConnect, ...rpc, ...privateBalance, ...(isDev ? ["ws:"] : [])],
  ["frame-src", ...privy, turnstile],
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

// Already passed into the image build. A stale tab then hard-reloads on client
// navigation instead of mixing deployments. This does not keep the previous
// build's hashed files on disk.
const deploymentId = process.env.NEXT_PUBLIC_COMMIT_SHA?.trim();

/**
 * The private balance SDK's Poseidon hasher carries its WebAssembly inline, but
 * its loader still holds `new URL("x.wasm", import.meta.url)` fallbacks for two
 * files that sit one folder above the bundle. Bundlers resolve those eagerly
 * and fail the build. Point both names at the real files: they are emitted as
 * static assets and, because the inline copy is always used, never fetched.
 */
function hasherWasmFiles(): Record<string, string> {
  const names = ["light_wasm_hasher_bg.wasm", "hasher_wasm_simd_bg.wasm"];
  const modules = join(process.cwd(), "node_modules");
  const spr = join(modules, "@heliuslabs", "spr");
  const candidates = [
    // pnpm keeps a package's dependencies beside its real location.
    ...(existsSync(spr) ? [join(realpathSync(spr), "..", "..", "@lightprotocol", "hasher.rs", "dist")] : []),
    join(modules, "@lightprotocol", "hasher.rs", "dist"),
  ];
  const dist = candidates.find((folder) => names.every((name) => existsSync(join(folder, name))));
  if (!dist) throw new Error("Private balance: @lightprotocol/hasher.rs WebAssembly files were not found. Run the install again.");
  return Object.fromEntries(names.map((name) => [name, join(dist, name)]));
}
const hasherWasm = hasherWasmFiles();
const fromRoot = (file: string) => `./${relative(process.cwd(), file).split(sep).join("/")}`;

// The production release image sets this. That deploy is gated on master CI,
// whose App build job type-checks the same commit, so checking again only
// adds time.
const skipBuildTypecheck = process.env.OREN_SKIP_BUILD_TYPECHECK === "1";

const nextConfig: NextConfig = {
  output: "standalone",
  turbopack: {
    resolveAlias: Object.fromEntries(Object.entries(hasherWasm).map(([name, file]) => [name, fromRoot(file)])),
  },
  // `next dev --webpack` needs the same two names.
  webpack(config) {
    for (const [name, file] of Object.entries(hasherWasm)) config.resolve.alias[`${name}$`] = file;
    return config;
  },
  ...(deploymentId ? { deploymentId } : {}),
  experimental: {
    // Reuse a visited dynamic page (a stock, a tab) for 30 seconds on back-and-forth
    // navigation instead of asking the server again. Live numbers refresh client side.
    staleTimes: { dynamic: 30 },
  },
  ...(skipBuildTypecheck ? { typescript: { ignoreBuildErrors: true } } : {}),
  async rewrites() {
    // One manifest, generated by app/manifest.ts. /manifest.json is the path
    // some installers and stores request; Next serves the file at .webmanifest.
    const manifest = { source: "/manifest.json", destination: "/manifest.webmanifest" };
    return devApiProxyUrl
      ? [manifest, { source: "/api/:path*", destination: `${devApiProxyUrl}/:path*` }]
      : [manifest];
  },
  async headers() {
    return [
      { source: "/:path*", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy }] },
      {
        source: "/videos/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      ...[
        "/icon-192.png", "/icon-512.png", "/icon-maskable-192.png", "/icon-maskable-512.png",
        "/pwa/:path*",
        "/oren-mark.svg", "/oren-email-mark.png", "/oren-error-landscape.png", "/usdc.svg",
        "/file.svg", "/globe.svg", "/next.svg", "/vercel.svg", "/window.svg",
        "/oren-editorial-landscape-hero.webp", "/oren-market-landscape-hero.webp", "/agents-coastal-garden-hero.webp",
        "/landing/:path*",

        // Only screenshot files: /changelog and its HTML entries keep Next's cache policy.
        "/changelog/:file([^/]+\\.webp)",
      ].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, must-revalidate" }],
      })),
      // Wrapped's story assets: fetched on every play, often over slow mobile data. Kept a
      // day and served stale for a week while the browser checks for a newer copy; a
      // changed painting should get a new file name.
      ...["/wrapped/scenes/:path*", "/wrapped/grain/:path*", "/wrapped/examples/:path*", "/wrapped/golden-hour.mp3", "/wrapped/sol.png"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      })),
    ];
  },
  outputFileTracingIncludes: {
    "/changelog": ["./content/changelog/*.json"],
    "/changelog/*": ["./content/changelog/*.json"],
    // Rebuilt at runtime every six hours, so it reads the entries outside the build.
    "/sitemap.xml": ["./content/changelog/*.json"],
    // Wrapped images, scenes and video read their fonts from disk by a computed path, which file tracing can't follow.
    "/wrapped/*/image": [
      "./node_modules/@fontsource/inter/files/inter-latin*-{400,500,600,700}-normal.woff",
      "./node_modules/@fontsource/onest/files/onest-latin-{400,500}-normal.woff",
    ],
    // Stock cards read Onest by a computed path (latin and latin-ext, 500 and 600).
    // Wrapped's includes stop at latin 400 and 500, so this route lists its own files.
    "/app/stocks/*/opengraph-image/*": [
      "./node_modules/@fontsource/onest/files/onest-latin*-{500,600}-normal.woff",
      "./app/opengraph-image.png",
    ],
    "/wrapped/og": ["./node_modules/@fontsource/onest/files/onest-latin-{400,500}-normal.woff"],
    "/wrapped/*/scene/*": ["./node_modules/@fontsource/inter/files/inter-latin*-{400,500,600,700}-normal.woff"],
    "/wrapped/*/video": ["./node_modules/@fontsource/inter/files/inter-latin*-{400,500,600,700}-normal.woff"],
    // The card image reads its fonts from disk by a computed path, which file tracing can't follow.
    "/card/*/video": ["./node_modules/@fontsource/onest/files/onest-latin*-{400,500,600,700}-normal.woff"],
    "/card/*/image": ["./node_modules/@fontsource/onest/files/onest-latin*-{400,500,600,700}-normal.woff"],
  },
  async redirects() {
    return [
      { source: "/app/stocks/cheescake-factory", destination: "/app/stocks/cheesecake-factory", permanent: true },
      { source: "/stocks/cheescake-factory", destination: "/app/stocks/cheesecake-factory", permanent: true },
      { source: "/activity", destination: "/app", permanent: false },
      { source: "/news", destination: "/app/explore", permanent: false },
      { source: "/explore", destination: "/app/explore", permanent: false },
      { source: "/calendar", destination: "/app/calendar", permanent: false },
      { source: "/deposit", destination: "/app/deposit", permanent: false },
      { source: "/leaderboard/:path*", destination: "/app/leaderboard/:path*", permanent: false },
      { source: "/markets", destination: "/app/markets", permanent: false },
      { source: "/overview", destination: "/app/overview", permanent: false },
      { source: "/portfolio", destination: "/app/portfolio", permanent: false },
      { source: "/stocks/:path*", destination: "/app/stocks/:path*", permanent: false },
      { source: "/vault", destination: "/app/vault", permanent: false },
      { source: "/venues", destination: "/app/venues", permanent: false },
      // Strategies became agents: a run is an agent, a version a playbook.
      { source: "/app/strategies", destination: "/app/agents", permanent: true },
      { source: "/app/strategies/runs/:runId", destination: "/app/agents/:runId", permanent: true },
      { source: "/app/strategies/tests/:testId", destination: "/app/agents/tests/:testId", permanent: true },
      { source: "/app/strategies/:versionId", destination: "/app/agents/playbooks/:versionId", permanent: true },
      { source: "/changelog/send-cash-and-stocks", destination: "/changelog/transfer-stablecoins-and-stocks", permanent: true },
    ];
  },
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
