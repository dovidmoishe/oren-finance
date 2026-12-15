/**
 * Who is asking, for the API's abuse limits only (`apps/api/src/abuse`): a random device id this
 * browser keeps, and a hash of stable browser settings. The server HMACs both before using
 * them as limit keys. Neither is an account, and neither goes to analytics or logs here.
 */

const DEVICE_KEY = "oren.device";
const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;
/** Longest a request waits for the fingerprint; after that it goes without one. */
const FINGERPRINT_WAIT_MS = 50;

export const DEVICE_HEADER = "x-oren-device";
export const FINGERPRINT_HEADER = "x-oren-fp";

let memoryDeviceId: string | undefined;

function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * This browser's device id: made once and kept in local storage. Blocked storage keeps it in
 * memory for this page instead, so the id is still stable within the visit.
 */
export function deviceId(): string {
  if (memoryDeviceId) return memoryDeviceId;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(DEVICE_KEY);
  } catch {
    // Documented fallback: unreadable storage means a fresh id for this page.
  }
  if (stored && DEVICE_ID.test(stored)) {
    memoryDeviceId = stored;
    return stored;
  }
  const id = randomId();
  memoryDeviceId = id;
  try {
    window.localStorage.setItem(DEVICE_KEY, id);
  } catch {
    // Documented fallback: the id lives in memory until the page closes.
  }
  return id;
}

/** The browser settings the fingerprint hashes. No canvas, audio or WebGL probing. */
export type FingerprintSignals = {
  userAgent: string;
  languages: readonly string[];
  timeZone: string;
  screenWidth: number;
  screenHeight: number;
  colorDepth: number;
  devicePixelRatio: number;
  platform: string;
  hardwareConcurrency: number;
  deviceMemory: number;
  maxTouchPoints: number;
};

/** One fixed key order, so the same browser always hashes the same text. Pure. */
export function canonicalSignals(signals: FingerprintSignals): string {
  return JSON.stringify([
    signals.userAgent,
    [...signals.languages],
    signals.timeZone,
    signals.screenWidth,
    signals.screenHeight,
    signals.colorDepth,
    signals.devicePixelRatio,
    signals.platform,
    signals.hardwareConcurrency,
    signals.deviceMemory,
    signals.maxTouchPoints,
  ]);
}

/** Lowercase hex SHA-256 of the text. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readSignals(): FingerprintSignals {
  // `deviceMemory` is Chromium-only and missing from the DOM types.
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return {
    userAgent: navigator.userAgent,
    languages: navigator.languages ?? [navigator.language],
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
    screenWidth: screen.width,
    screenHeight: screen.height,
    colorDepth: screen.colorDepth,
    devicePixelRatio: window.devicePixelRatio,
    platform: navigator.platform ?? "",
    hardwareConcurrency: navigator.hardwareConcurrency ?? 0,
    deviceMemory: typeof memory === "number" ? memory : 0,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
  };
}

let fingerprintPromise: Promise<string | undefined> | undefined;

/**
 * The hash of this browser's settings, worked out once per page. Undefined where hashing isn't
 * available (an insecure context has no `crypto.subtle`).
 */
export function fingerprint(): Promise<string | undefined> {
  fingerprintPromise ??= Promise.resolve()
    .then(() => sha256Hex(canonicalSignals(readSignals())))
    .catch(() => {
      // Documented fallback: requests go without a fingerprint and the server limits them more strictly.
      return undefined;
    });
  return fingerprintPromise;
}

/**
 * The identity headers for an API request, in the browser only. Waits at most ~50 ms for the
 * fingerprint, then sends without it rather than hold the request up.
 */
export async function clientIdentityHeaders(): Promise<Record<string, string>> {
  if (typeof window === "undefined") return {};
  const headers: Record<string, string> = { [DEVICE_HEADER]: deviceId() };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), FINGERPRINT_WAIT_MS);
  });
  const hash = await Promise.race([fingerprint(), late]);
  clearTimeout(timer);
  if (hash) headers[FINGERPRINT_HEADER] = hash;
  return headers;
}
