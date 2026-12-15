import { isServer, QueryClient } from "@tanstack/react-query";

/**
 * House defaults for server state. Reads stay fresh for 30 seconds (the window
 * the old hand-written caches used) and are not refetched on window focus or
 * retried, matching how the app behaved before. Mutations move money and are
 * never retried: the API client keeps that rule too.
 */
export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: false,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  });
}

let browserClient: QueryClient | undefined;

/** One client per browser tab; a fresh one per server render so users never share data. */
export function getQueryClient() {
  if (isServer) return makeQueryClient();
  browserClient ??= makeQueryClient();
  return browserClient;
}
