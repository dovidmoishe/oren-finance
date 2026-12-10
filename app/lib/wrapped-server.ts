import "server-only";
import type { Wrapped, WrappedFeaturedResponse, WrappedKind, WrappedPrivateStats, WrappedStats } from "@/types/wrapped";
import { serverApiBase } from "./seo-data";
import { isWrappedId } from "./wrapped";

/**
 * Server-side read of a public Wrapped: null when it doesn't exist, undefined when the API
 * can't answer. Cached for 15 seconds; `fresh` skips the cache (after a switch of kind).
 */
export async function fetchWrapped(id: string, options: { fresh?: boolean; kind?: WrappedKind } = {}): Promise<Wrapped | null | undefined> {
  if (!isWrappedId(id)) return null;
  const base = serverApiBase();
  if (!base) return undefined;
  try {
    const url = new URL(`${base}/wrapped/${id}`);
    if (options.kind) url.searchParams.set("kind", options.kind);
    const response = await fetch(url, {
      ...(options.fresh ? { cache: "no-store" as const } : { next: { revalidate: 15 } }),
      signal: AbortSignal.timeout(3_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    return (await response.json()) as Wrapped;
  } catch {
    return undefined;
  }
}

/**
 * The owner's own figures (profit, plays, amounts) for one of their Wrapped, read with
 * their sign-in so private scenes can be drawn for them alone. "missing" when it isn't
 * theirs (or doesn't exist), "unavailable" when the API couldn't answer.
 */
export async function fetchOwnerWrapped(
  id: string,
  authorization: string,
  kind?: WrappedKind,
): Promise<Pick<Wrapped, "stats" | "amounts"> | "missing" | "unavailable"> {
  const base = serverApiBase();
  if (!base) return "unavailable";
  if (!isWrappedId(id) || !/^Bearer [\w.-]+$/.test(authorization)) return "missing";
  try {
    const url = new URL(`${base}/wrapped/${id}/private`);
    if (kind) url.searchParams.set("kind", kind);
    const response = await fetch(url, { cache: "no-store", headers: { Authorization: authorization }, signal: AbortSignal.timeout(5_000) });
    if ([400, 401, 403, 404].includes(response.status)) return "missing";
    if (!response.ok) return "unavailable";
    const body = (await response.json()) as { stats: WrappedStats; private: WrappedPrivateStats };
    return { stats: body.stats, amounts: body.private };
  } catch {
    return "unavailable";
  }
}

/**
 * The cards featured on the Wrapped page this year, cached for a minute. Empty when there
 * are none or the API can't answer: the page simply leaves the section out.
 */
export async function fetchFeatured(): Promise<WrappedFeaturedResponse["features"]> {
  const base = serverApiBase();
  if (!base) return [];
  try {
    const response = await fetch(`${base}/wrapped/featured`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(3_000) });
    if (!response.ok) return [];
    const body = (await response.json()) as WrappedFeaturedResponse;
    return Array.isArray(body.features) ? body.features : [];
  } catch {
    return [];
  }
}
