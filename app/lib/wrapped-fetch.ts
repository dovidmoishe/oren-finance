import "server-only";

import { lookup, type LookupAddress, type LookupOptions } from "node:dns";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";

/** Token logos are small; anything bigger isn't a logo. */
export const MAX_IMAGE_BYTES = 600_000;
/** The whole fetch, start to last byte. */
const FETCH_MS = 3_000;
/** Remote image fetches in flight across this process. */
export const MAX_ACTIVE_FETCHES = 16;
let activeFetches = 0;

/** Hosts a token's metadata must never make the server fetch: loopback, private and link-local. */
function blockedHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  // Any IP literal: public logos are served from names, not raw addresses.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return true;
  return false;
}

/** Addresses the server must never connect to for someone else's URL. */
const PRIVATE_V4 = new BlockList();
// Kept apart: a BlockList also tests IPv4 addresses against its IPv6 rules as ::ffff:
// mapped addresses, so one shared list would block every IPv4 address.
const PRIVATE_V6 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  PRIVATE_V4.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  // IPv4-mapped, NAT64 and 6to4 can all reach an IPv4 address by another name.
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  PRIVATE_V6.addSubnet(network, prefix, "ipv6");

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 0) return false;
  return family === 4 ? !PRIVATE_V4.check(address, "ipv4") : !PRIVATE_V6.check(address, "ipv6");
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * A DNS lookup that refuses the whole host when any address it resolves to is private.
 * The socket connects to the address checked here, so a second answer (DNS rebinding)
 * never gets a say.
 */
function publicLookup(hostname: string, options: LookupOptions, callback: LookupCallback) {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (!addresses.length || !addresses.every((entry) => isPublicAddress(entry.address))) {
      const blocked: NodeJS.ErrnoException = new Error(`Refusing non-public address for ${hostname}`);
      blocked.code = "EBLOCKED";
      return callback(blocked, "");
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

/**
 * One GET with no redirects, resolved only to public addresses. `signal` is the hard
 * deadline: it ends the request at any stage, DNS and headers included, not only after
 * a quiet spell like `timeout` does.
 */
function get(url: URL, timeoutMs: number, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: "GET", lookup: publicLookup as never, timeout: timeoutMs, signal, headers: { accept: "image/*" } }, resolve);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

/** Reads at most `limit` bytes within the deadline; undefined when the body is bigger. */
function readCapped(response: IncomingMessage, limit: number, deadline: number): Promise<Buffer | undefined> {
  const declared = Number(response.headers["content-length"]);
  if (declared > limit) {
    response.destroy();
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => finish(undefined), Math.max(0, deadline - Date.now()));
    const finish = (value: Buffer | undefined) => {
      clearTimeout(timer);
      if (!value) response.destroy();
      resolve(value);
    };
    response.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > limit) return finish(undefined);
      chunks.push(chunk);
    });
    response.on("end", () => finish(Buffer.concat(chunks)));
    response.on("error", () => finish(undefined));
  });
}

/**
 * Fetches a remote image named by on-chain metadata, which anyone can set: https on the
 * default port only, no credentials, no redirects, only hosts whose every address is
 * public, an allowed image type, and at most 600 KB within 3 seconds. Undefined when any
 * of that fails.
 */
export async function fetchRemoteImage(src: string, types: ReadonlySet<string>): Promise<{ type: string; bytes: Buffer } | undefined> {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || blockedHost(url.hostname)) return undefined;
  // A process-wide cap: past it, a logo is skipped (the card shows its letter) rather
  // than queued, so slow hosts can't tie up the server's sockets or memory.
  if (activeFetches >= MAX_ACTIVE_FETCHES) return undefined;
  activeFetches += 1;
  try {
    const deadline = Date.now() + FETCH_MS;
    const response = await get(url, FETCH_MS, AbortSignal.timeout(FETCH_MS));
    const status = response.statusCode ?? 0;
    const type = response.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (status < 200 || status >= 300 || !types.has(type)) {
      response.destroy();
      return undefined;
    }
    const bytes = await readCapped(response, MAX_IMAGE_BYTES, deadline);
    return bytes ? { type, bytes } : undefined;
  } catch {
    return undefined;
  } finally {
    activeFetches -= 1;
  }
}
