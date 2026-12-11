import { createHmac } from 'node:crypto';
import { clientIp, lookupLimitKey } from '../common/rate-limit';

/**
 * Who is asking, as far as the server can tell without a sign-in. Every value
 * is HMAC-SHA256 hex under CLIENT_LIMIT_SECRET: raw IPs, device ids and
 * fingerprints never leave `readClientIdentity`.
 */
export interface ClientIdentity {
  /** The client's IPv4 address or IPv6 /64. */
  network: string;
  /** `x-oren-device`: a random id the web app keeps in localStorage. */
  device?: string;
  /** `x-oren-fp`: SHA-256 hex the web app computes from stable browser signals. */
  fingerprint?: string;
  /** User-Agent, Accept-Language and the platform/mobile client hints together. */
  agent: string;
}

/** The request fields `readClientIdentity` reads (Express requests fit). */
export interface ClientRequest {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}

export const DEVICE_HEADER = 'x-oren-device';
export const FINGERPRINT_HEADER = 'x-oren-fp';

const DEVICE = /^[A-Za-z0-9_-]{16,64}$/;
const FINGERPRINT = /^[a-f0-9]{64}$/;
const AGENT_HEADERS = [
  'user-agent',
  'accept-language',
  'sec-ch-ua-platform',
  'sec-ch-ua-mobile',
] as const;

/**
 * HMAC-SHA256 hex of `value`, labelled so equal strings in different roles
 * (a device id that happens to equal an IP) never share a hash.
 */
export function hashClientValue(
  secret: string,
  label: string,
  value: string,
): string {
  return createHmac('sha256', secret)
    .update(`${label}\n${value}`)
    .digest('hex');
}

function header(request: ClientRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** Reads and hashes the client's limiter identity. Pure: no I/O, no logging. */
export function readClientIdentity(
  request: ClientRequest,
  secret: string,
): ClientIdentity {
  const network = lookupLimitKey(clientIp(request));
  const device = header(request, DEVICE_HEADER)?.trim();
  const fingerprint = header(request, FINGERPRINT_HEADER)?.trim();
  // Header values are joined in a fixed order; a missing one stays empty so
  // "no hints" and "empty hints" hash the same.
  const agent = AGENT_HEADERS.map((name) => header(request, name) ?? '').join(
    '\n',
  );
  return {
    network: hashClientValue(secret, 'network', network),
    ...(device && DEVICE.test(device)
      ? { device: hashClientValue(secret, 'device', device) }
      : {}),
    ...(fingerprint && FINGERPRINT.test(fingerprint)
      ? { fingerprint: hashClientValue(secret, 'fingerprint', fingerprint) }
      : {}),
    agent: hashClientValue(secret, 'agent', agent),
  };
}
