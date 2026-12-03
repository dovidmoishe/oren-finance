import "server-only";

/** Token logos are small; anything bigger isn't a logo. */
export const MAX_IMAGE_BYTES = 600_000;

/** Hosts a token's metadata must never make the server fetch: loopback, private and link-local. */
function blockedHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  // Any IP literal: public logos are served from names, not raw addresses.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return true;
  return false;
}

/** Reads at most `limit` bytes; undefined when the body is bigger. */
async function readCapped(response: Response, limit: number): Promise<Buffer | undefined> {
  const declared = Number(response.headers.get("content-length"));
  if (declared > limit) return undefined;
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      void reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Fetches a remote image named by on-chain metadata, which anyone can set: https on the
 * default port only, no credentials, no redirects, no private hosts, an allowed image type,
 * and at most 600 KB. Undefined when any of that fails.
 */
export async function fetchRemoteImage(src: string, types: ReadonlySet<string>): Promise<{ type: string; bytes: Buffer } | undefined> {
  try {
    const url = new URL(src);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || blockedHost(url.hostname)) return undefined;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(3_000) });
    const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!response.ok || !types.has(type)) {
      void response.body?.cancel();
      return undefined;
    }
    const bytes = await readCapped(response, MAX_IMAGE_BYTES);
    return bytes ? { type, bytes } : undefined;
  } catch {
    return undefined;
  }
}
