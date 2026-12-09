"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import type { ParamValue, RunLimits } from "@/lib/strategies";
import {
  getRun,
  getStrategyAccess,
  getVersion,
  listRuns,
  listStrategies,
  runAction,
  setRunLimits,
  setRunParams,
  startRun,
  getTest,
  listTests,
  startTest,
} from "@/services/strategies-api";

type TokenProvider = () => Promise<string | null>;

/** Disabled until sign-in, so `queryFn` only runs with a user. */
const SIGNED_OUT = ["account", "none", "strategies"] as const;

/** Whether strategies are open to this user (everyone, or a listed tester). */
export function useStrategyAccessQuery(userId: string | undefined, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategyAccess(userId) : SIGNED_OUT,
    queryFn: ({ signal }) => getStrategyAccess(getAccessToken, signal),
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
  });
}

/** The strategies a user can run, with the limit labels and cost budget the forms use. */
export function useStrategiesQuery(userId: string | undefined, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategies(userId) : SIGNED_OUT,
    queryFn: ({ signal }) => listStrategies(getAccessToken, signal),
    enabled: Boolean(userId),
  });
}

export function useStrategyRunsQuery(userId: string | undefined, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategyRuns(userId) : SIGNED_OUT,
    queryFn: ({ signal }) => listRuns(getAccessToken, signal).then((r) => r.runs),
    enabled: Boolean(userId),
  });
}

export function useStrategyVersionQuery(userId: string | undefined, versionId: string, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategyVersion(userId, versionId) : SIGNED_OUT,
    queryFn: ({ signal }) => getVersion(getAccessToken, versionId, signal),
    enabled: Boolean(userId),
  });
}

export function useStrategyRunQuery(userId: string | undefined, runId: string, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategyRun(userId, runId) : SIGNED_OUT,
    queryFn: ({ signal }) => getRun(getAccessToken, runId, signal),
    enabled: Boolean(userId),
  });
}

export type StartRunInput = Parameters<typeof startRun>[1];

/** Starts a paper run once (never retried) and refreshes the run list. */
export function useStartStrategyRun(userId: string | undefined, getAccessToken: TokenProvider) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: StartRunInput) => startRun(getAccessToken, input),
    retry: false,
    onSuccess: () => {
      if (userId) void client.invalidateQueries({ queryKey: queryKeys.account.strategyRuns(userId) });
    },
  });
}

export type RunChange =
  | { kind: "params"; params: Record<string, ParamValue> }
  | { kind: "limits"; limits: RunLimits }
  | { kind: "pause" | "resume" | "end" };

/** Pauses, resumes or ends a run, or changes its settings or limits, then reloads it. */
export function useChangeStrategyRun(userId: string | undefined, runId: string, getAccessToken: TokenProvider) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: RunChange) => {
      if (change.kind === "params") return setRunParams(getAccessToken, runId, change.params);
      if (change.kind === "limits") return setRunLimits(getAccessToken, runId, change.limits);
      return runAction(getAccessToken, runId, change.kind);
    },
    retry: false,
    onSuccess: () => {
      if (!userId) return;
      void client.invalidateQueries({ queryKey: queryKeys.account.strategyRun(userId, runId) });
      void client.invalidateQueries({ queryKey: queryKeys.account.strategyRuns(userId) });
    },
  });
}

/** The user's latest tests, for the strategies home and the version page. */
export function useStrategyTestsQuery(userId: string | undefined, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategyTests(userId) : SIGNED_OUT,
    queryFn: ({ signal }) => listTests(getAccessToken, signal),
    enabled: Boolean(userId),
  });
}

/** How often a running test is polled. */
const TEST_POLL_MS = 2_000;

/** One test; polled while it runs, then left alone. */
export function useStrategyTestQuery(userId: string | undefined, testId: string, getAccessToken: TokenProvider) {
  return useQuery({
    queryKey: userId ? queryKeys.account.strategyTest(userId, testId) : SIGNED_OUT,
    queryFn: ({ signal }) => getTest(getAccessToken, testId, signal),
    enabled: Boolean(userId),
    refetchInterval: (query) => (query.state.data?.status === "running" ? TEST_POLL_MS : false),
  });
}

export type StartTestInput = Parameters<typeof startTest>[2];

/** Starts a two-week test once (never retried) and refreshes the test list. */
export function useStartStrategyTest(userId: string | undefined, versionId: string, getAccessToken: TokenProvider) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: StartTestInput) => startTest(getAccessToken, versionId, input),
    retry: false,
    onSuccess: () => {
      if (userId) void client.invalidateQueries({ queryKey: queryKeys.account.strategyTests(userId) });
    },
  });
}
