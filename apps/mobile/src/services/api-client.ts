import { API_BASE_URL } from './config'
import { sessionAuthorization } from './session-token'

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type Query = Record<string, string | number | boolean | undefined>

type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown
  query?: Query
  /** Attach the wallet session bearer token. */
  authenticated?: boolean
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, query, authenticated, headers, ...init } = options
  const isRead = (init.method ?? 'GET').toUpperCase() === 'GET'
  // Reads time out; financial mutations are never retried or cut short here.
  const signal = isRead ? anySignal(init.signal, AbortSignal.timeout(15_000)) : init.signal

  const response = await fetch(buildApiUrl(path, query), {
    ...init,
    signal,
    headers: {
      Accept: 'application/json',
      ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(authenticated ? await sessionAuthorization() : {}),
      ...(headers as Record<string, string> | undefined),
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  })

  const payload = await response.json().catch(() => undefined)
  if (!response.ok) throw toApiError(response.status, payload)
  return payload as T
}

export function toApiError(status: number, payload: unknown) {
  const message =
    typeof payload === 'object' && payload && 'message' in payload
      ? String((payload as { message: unknown }).message)
      : `Request failed with status ${status}`
  return new ApiError(message, status, payload)
}

export function buildApiUrl(path: string, query?: Query) {
  const base = API_BASE_URL.endsWith('/') ? API_BASE_URL : `${API_BASE_URL}/`
  const url = new URL(path.replace(/^\/+/, ''), base)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value))
  }
  return url.toString()
}

function anySignal(...signals: (AbortSignal | null | undefined)[]) {
  const controller = new AbortController()
  for (const signal of signals) {
    if (!signal) continue
    if (signal.aborted) {
      controller.abort(signal.reason)
      break
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
  }
  return controller.signal
}
