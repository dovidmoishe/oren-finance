import { recordPerformanceMetric } from "../lib/performance-client";
import { resourceBucket } from "../lib/performance-schema";
import { clientIdentityHeaders } from "../lib/client-identity";

const API_BASE_URL = process.env.NEXT_PUBLIC_OREN_API_URL ?? "http://localhost:3000/api";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
};

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const identity = needsPreflight(options) ? await clientIdentityHeaders() : {};
  return requestUrl<T>(buildApiUrl(path, options.query), {
    ...options,
    headers: { ...identity, ...headerRecord(options.headers) },
  });
}

/**
 * The device and fingerprint headers (see `lib/client-identity`) feed the API's abuse limits.
 * They go on every request that is already preflighted cross-origin (a write, or one with its
 * own headers such as a bearer token). A plain public GET stays a "simple" request: adding
 * them there would put a CORS preflight in front of every market read. The MCP and OAuth
 * routes (`requestUrl` alone) answer CORS themselves, so they don't get them either.
 */
function needsPreflight(options: RequestOptions) {
  const method = (options.method ?? "GET").toUpperCase();
  return (method !== "GET" && method !== "HEAD") || Object.keys(headerRecord(options.headers)).length > 0;
}

function headerRecord(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  return headers;
}

/**
 * The same request as `apiRequest`, for an absolute URL outside the `/api`
 * prefix (the OAuth and MCP routes at the API origin). It keeps the read
 * timeout, the `ApiError` and the no-retry rule for mutations.
 */
export async function requestUrl<T>(url: URL, options: RequestOptions = {}): Promise<T> {
  const isRead = (options.method ?? "GET").toUpperCase() === "GET";
  const started = Date.now();
  // Read-only requests can time out; financial mutations keep their durable
  // submission/recovery semantics and are never retried here.
  const deadline = isRead ? new AbortController() : undefined;
  const abort = () => deadline?.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = deadline ? setTimeout(() => deadline.abort(), 15_000) : undefined;
  try {
    const response = await fetch(url, {
      ...options,
      signal: deadline?.signal ?? options.signal,
      headers: {
        // A JSON content type on public GETs forces a needless CORS preflight.
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    const payload = await response.json().catch(() => undefined);

    if (!response.ok) {
      const message =
        typeof payload === "object" && payload && "message" in payload
          ? String(payload.message)
          : `Request failed with status ${response.status}`;
      throw new ApiError(message, response.status, payload);
    }

    return payload as T;
  } finally {
    if (isRead) recordPerformanceMetric({ name: "read", value: Date.now() - started, resource: resourceBucket(url.pathname) });
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  }
}

export function buildApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
) {
  const baseUrl = API_BASE_URL.endsWith("/") ? API_BASE_URL : `${API_BASE_URL}/`;
  const requestPath = path.replace(/^\/+/, "");
  const origin = globalThis.window?.location.origin ?? globalThis.location?.origin ?? "http://localhost";
  const resolvedBase = baseUrl.startsWith("/")
    ? new URL(baseUrl, origin)
    : baseUrl;
  const url = new URL(requestPath, resolvedBase);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url;
}
