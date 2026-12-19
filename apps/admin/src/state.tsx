import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  keepPreviousData,
  QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, ApiError, setCsrfToken } from "./api";
import { initialRange, previousRange, validRange } from "./model";
import type { Session } from "./types";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) =>
        !(error instanceof ApiError && [401, 403].includes(error.status)) &&
        count < 1,
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

interface AuthState {
  session: Session | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<unknown>;
  clear: () => void;
}
const AuthContext = createContext<AuthState>(null!);
export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      try {
        const session = await api<Session>("auth/session");
        setCsrfToken(session.csrfToken);
        return session;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 0,
  });
  const clear = () => {
    setCsrfToken("");
    void client.cancelQueries();
    client.setQueryData(["session"], null);
    client.removeQueries({
      predicate: (query) => query.queryKey[0] !== "session",
    });
  };
  useEffect(() => {
    const expire = () => {
      setCsrfToken("");
      void client.cancelQueries();
      client.setQueryData(["session"], null);
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== "session",
      });
    };
    window.addEventListener("admin-session-expired", expire);
    return () => window.removeEventListener("admin-session-expired", expire);
  }, [client]);
  return (
    <AuthContext
      value={{
        session: query.data ?? null,
        loading: query.isPending,
        error: query.error,
        refresh: query.refetch,
        clear,
      }}
    >
      {children}
    </AuthContext>
  );
}
export const useAuth = () => useContext(AuthContext);

interface ReportState {
  from: string;
  to: string;
  timezone: string;
  params: URLSearchParams;
  valid: boolean;
  update: (value: { from?: string; to?: string; timezone?: string }) => void;
}
const ReportContext = createContext<ReportState>(null!);
export function ReportProvider({ children }: { children: ReactNode }) {
  const [range, setRange] = useState(() => ({
    ...initialRange(),
    timezone: "Africa/Lagos",
  }));
  const params = new URLSearchParams(range);
  return (
    <ReportContext
      value={{
        ...range,
        params,
        valid: validRange(range.from, range.to),
        update: (value) => setRange((old) => ({ ...old, ...value })),
      }}
    >
      {children}
    </ReportContext>
  );
}
export const useReport = () => useContext(ReportContext);
/** The selected range, or the one of the same length just before it. */
export function useRangeParams(previous = false) {
  const { from, to, timezone, valid } = useReport();
  const range = previous && valid ? previousRange(from, to) : { from, to };
  return { params: new URLSearchParams({ ...range, timezone }), valid };
}

/**
 * A dated admin API read for the selected range, or with `previous` the range
 * just before it, checked by `parse` when given. A new range keeps the last
 * result on screen, dimmed, until it loads.
 */
export function useRangeQuery<T>(
  path: string,
  {
    extra = "",
    previous = false,
    enabled = true,
    parse,
  }: {
    extra?: string;
    previous?: boolean;
    enabled?: boolean;
    parse?: (value: unknown) => T;
  } = {},
) {
  const { params, valid } = useRangeParams(previous);
  return useQuery<T>({
    queryKey: ["report", path, params.toString(), extra],
    queryFn: async () => {
      const value = await api<unknown>(`${path}?${params}${extra}`);
      // Without a parser the endpoint's documented shape is trusted as before.
      return parse ? parse(value) : (value as T);
    },
    enabled: valid && enabled,
    placeholderData: keepPreviousData,
  });
}

/** A growth report from /api/admin/reports. */
export function useReportQuery<T>(
  endpoint: string,
  extra = "",
  options: { previous?: boolean; parse?: (value: unknown) => T } = {},
) {
  return useRangeQuery<T>(`reports/${endpoint}`, { extra, ...options });
}
