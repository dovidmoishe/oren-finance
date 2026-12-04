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

type RemoteImage = { type: string; bytes: Buffer };

/** A URL the fetcher may request: https on the default port, no credentials, a public-looking name. */
function allowedUrl(url: URL) {
  return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") && !blockedHost(url.hostname);
}

/** Redirects followed per fetch; each hop is checked like the first URL. */
const MAX_REDIRECTS = 3;

/** One image from one URL, following a few checked redirects, all within `signal`'s deadline. */
async function fetchOnce(start: URL, types: ReadonlySet<string>, signal: AbortSignal, deadline: number): Promise<RemoteImage | undefined> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!allowedUrl(url)) return undefined;
    // A process-wide cap: past it, a logo is skipped (the card shows its letter) rather
    // than queued, so slow hosts can't tie up the server's sockets or memory.
    if (activeFetches >= MAX_ACTIVE_FETCHES) return undefined;
    activeFetches += 1;
    try {
      const response = await get(url, FETCH_MS, signal);
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (status >= 300 && status < 400 && location) {
        response.destroy();
        url = new URL(location, url);
        continue;
      }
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
  return undefined;
}

/**
 * Public IPFS gateways, tried alongside the gateway a token's metadata names. That one is
 * often rate-limited (ipfs.io) or private to its owner (a dedicated Pinata gateway), while
 * the content is public and any gateway can serve it.
 */
const IPFS_GATEWAYS = ["https://ipfs.filebase.io/ipfs/", "https://gw.ipfs-lens.dev/ipfs/", "https://gateway.pinata.cloud/ipfs/", "https://ipfs.io/ipfs/"];

/** The IPFS content path (`<cid>/<path>`) in a logo URL, if it is one. */
export function ipfsPath(src: string): string | undefined {
  if (src.startsWith("ipfs://")) return src.slice("ipfs://".length).replace(/^ipfs\//, "") || undefined;
  try {
    const url = new URL(src);
    const inPath = url.pathname.match(/^\/ipfs\/([A-Za-z0-9]{46,}(?:\/.*)?)$/);
    if (inPath) return inPath[1] + url.search;
    // Subdomain gateways: https://<cid>.ipfs.<gateway>/<path>
    const inHost = url.hostname.match(/^([a-z0-9]{46,})\.ipfs\./);
    if (inHost) return inHost[1] + (url.pathname === "/" ? "" : url.pathname) + url.search;
  } catch {
    /* Not a URL. */
  }
  return undefined;
}

/** Where to look for a logo: its own URL, and for IPFS content, other public gateways. */
export function logoCandidates(src: string): string[] {
  const path = ipfsPath(src);
  const own = src.startsWith("ipfs://") ? [] : [src];
  if (!path) return own;
  return [...new Set([...own, ...IPFS_GATEWAYS.map((gateway) => gateway + path)])];
}

/** Images already fetched, by source URL, so a logo is fetched once a day, not once per card. */
const found = new Map<string, { at: number; image: RemoteImage | undefined }>();
const FOUND_MS = 24 * 60 * 60_000;
/** A logo that couldn't be had is tried again after this. */
const MISSING_MS = 5 * 60_000;
const FOUND_BYTES = 24 * 1024 * 1024;
let foundBytes = 0;

function remember(key: string, image: RemoteImage | undefined) {
  const old = found.get(key);
  if (old?.image) foundBytes -= old.image.bytes.byteLength;
  found.delete(key);
  found.set(key, { at: Date.now(), image });
  if (image) foundBytes += image.bytes.byteLength;
  for (const [oldest, entry] of found) {
    if (foundBytes <= FOUND_BYTES && found.size <= 2_000) break;
    found.delete(oldest);
    if (entry.image) foundBytes -= entry.image.bytes.byteLength;
  }
}

/**
 * Fetches a remote image named by on-chain metadata, which anyone can set: https on the
 * default port only, no credentials, up to three redirects (each checked again), only
 * hosts whose every address is public, an allowed image type, and at most 600 KB within
 * 3 seconds. IPFS logos are raced across public gateways, and results are kept for a
 * day. Undefined when nothing works.
 */
export async function fetchRemoteImage(src: string, types: ReadonlySet<string>): Promise<RemoteImage | undefined> {
  const key = `${[...types].sort().join(",")} ${src}`;
  const cached = found.get(key);
  if (cached && Date.now() - cached.at < (cached.image ? FOUND_MS : MISSING_MS)) return cached.image;

  const urls = logoCandidates(src).flatMap((candidate) => {
    try {
      return [new URL(candidate)];
    } catch {
      return [];
    }
  });
  if (!urls.length) return undefined;
  const deadline = Date.now() + FETCH_MS;
  // One hard deadline for every candidate, and the losers stop as soon as one wins.
  const done = new AbortController();
  const signal = AbortSignal.any([AbortSignal.timeout(FETCH_MS), done.signal]);
  const image = await new Promise<RemoteImage | undefined>((resolve) => {
    let left = urls.length;
    for (const url of urls)
      void fetchOnce(url, types, signal, deadline).then((result) => {
        left -= 1;
        if (result) resolve(result);
        else if (!left) resolve(undefined);
      });
  });
  done.abort();
  remember(key, image);
  return image;
}
