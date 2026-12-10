import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { fetchSeoCatalog } from "@/lib/seo-catalog";
import type { CatalogStock } from "@/lib/seo";
import { looksLikeOldStockPath, oldStockRedirectPath } from "@/lib/stock-redirect";

// Old stock urls (/app/stocks/stock-cfdp5ssu) get a real 308 to the company slug. The page
// also calls permanentRedirect, but by then Next is streaming and the redirect lands in the
// HTML as a 200 page with a meta refresh. Proxy runs before rendering, so the status is real.
// The typo redirect for cheescake-factory stays in next.config.ts, which runs before this.

const CATALOG_TTL_MS = 10 * 60 * 1000;
const FAILURE_TTL_MS = 15 * 1000;
const CATALOG_TIMEOUT_MS = 4_000;

let cached: { catalog: CatalogStock[]; expires: number } | undefined;
let inflight: Promise<CatalogStock[]> | undefined;

/** Proxy has no data cache, so keep the catalog in this process for a few minutes. */
async function loadCatalog(): Promise<CatalogStock[]> {
  if (cached && cached.expires > Date.now()) return cached.catalog;
  inflight ??= (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<CatalogStock[]>((resolve) => {
      timer = setTimeout(() => resolve([]), CATALOG_TIMEOUT_MS);
    });
    const catalog = await Promise.race([fetchSeoCatalog({ cache: "no-store" }), timeout]).finally(() => clearTimeout(timer));
    cached = { catalog, expires: Date.now() + (catalog.length ? CATALOG_TTL_MS : FAILURE_TTL_MS) };
    return catalog;
  })().finally(() => {
    inflight = undefined;
  });
  return inflight;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!looksLikeOldStockPath(pathname)) return NextResponse.next();
  // An empty catalog (API down) lets the request through; the page still redirects in HTML.
  const target = oldStockRedirectPath(pathname, await loadCatalog());
  if (!target) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = target;
  return NextResponse.redirect(url, 308);
}

export const config = {
  matcher: ["/app/stocks/:path*"],
};
