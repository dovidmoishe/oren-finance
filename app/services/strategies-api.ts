import {
  parseStrategyTest,
  type ParamValue,
  type PriceMode,
  parseTestPeriods,
  type RunLimits,
  type StrategiesResponse,
  type VersionView,
  parseVersionHistory,
} from "../lib/strategies";
import { parseRename, parseRunSummaries, parseRunView } from "../lib/agents";
import { parseDraftView, type StrategyDraftView } from "../lib/strategy-drafts";
import { parseFinding, parseFindings } from "../lib/strategy-watch";
import { apiRequest } from "./api-client";

type AccessToken = () => Promise<string | null>;

async function authenticated<T>(
  getAccessToken: AccessToken,
  path: string,
  init: { method?: "GET" | "POST" | "PUT"; body?: object; signal?: AbortSignal } = {},
) {
  const token = await getAccessToken();
  init.signal?.throwIfAborted();
  if (!token) throw new Error("Sign in to use strategies");
  return apiRequest<T>(`/me${path}`, {
    ...init,
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
  });
}

/** Whether strategies are open to this user; parsed, since the page hides itself on it. */
export const getStrategyAccess = (t: AccessToken, signal?: AbortSignal) =>
  authenticated<unknown>(t, "/strategy-access", { signal }).then((body) => ({
    enabled: typeof body === "object" && body !== null && "enabled" in body && body.enabled === true,
  }));

export const listStrategies = (t: AccessToken, signal?: AbortSignal) =>
  authenticated<Omit<StrategiesResponse, "testPeriods"> & { testPeriods?: unknown }>(t, "/strategies", { signal }).then(
    (r): StrategiesResponse => ({ ...r, testPeriods: parseTestPeriods(r.testPeriods) }),
  );

export const getVersion = (t: AccessToken, id: string, signal?: AbortSignal) =>
  authenticated<Omit<VersionView, "history"> & { report?: unknown }>(t, `/strategies/versions/${encodeURIComponent(id)}`, { signal }).then(
    ({ report, ...view }): VersionView => ({ ...view, history: parseVersionHistory(report) }),
  );

/** The user's agents (paper runs), parsed. */
export const listRuns = (t: AccessToken, signal?: AbortSignal) =>
  authenticated<unknown>(t, "/strategy-runs", { signal }).then(parseRunSummaries);

export const getRun = (t: AccessToken, id: string, signal?: AbortSignal) =>
  authenticated<unknown>(t, `/strategy-runs/${encodeURIComponent(id)}`, { signal }).then(parseRunView);

export const startRun = (
  t: AccessToken,
  body: { versionId: string; assets: string[]; params: Record<string, ParamValue>; limits: RunLimits; priceMode?: PriceMode; sourceTestId?: string; name?: string },
) => authenticated<{ id: string }>(t, "/strategy-runs", { method: "POST", body });

/** Names an agent; a blank name goes back to its playbook's. */
export const renameRun = (t: AccessToken, id: string, name: string) =>
  authenticated<unknown>(t, `/strategy-runs/${encodeURIComponent(id)}/name`, { method: "PUT", body: { name } }).then(parseRename);

export const setRunParams = (t: AccessToken, id: string, params: Record<string, ParamValue>) =>
  authenticated<{ ok: true }>(t, `/strategy-runs/${encodeURIComponent(id)}/params`, { method: "PUT", body: { params } });

export const setRunLimits = (t: AccessToken, id: string, limits: RunLimits) =>
  authenticated<{ ok: true }>(t, `/strategy-runs/${encodeURIComponent(id)}/limits`, { method: "PUT", body: { limits } });

export const runAction = (t: AccessToken, id: string, action: "pause" | "resume" | "end") =>
  authenticated<{ ok: true }>(t, `/strategy-runs/${encodeURIComponent(id)}/${action}`, { method: "POST" });

/** The Watcher's open findings on a run. */
export const listFindings = (t: AccessToken, runId: string, signal?: AbortSignal) =>
  authenticated<unknown>(t, `/strategy-runs/${encodeURIComponent(runId)}/findings`, { signal }).then(parseFindings);

/** Applies a finding's proposed change, or dismisses the finding. */
export const actOnFinding = (t: AccessToken, runId: string, findingId: string, action: "apply" | "dismiss") =>
  authenticated<unknown>(
    t,
    `/strategy-runs/${encodeURIComponent(runId)}/findings/${encodeURIComponent(findingId)}/${action}`,
    { method: "POST" },
  ).then(parseFinding);

export const getDraft = (t: AccessToken, id: string, signal?: AbortSignal) =>
  authenticated<unknown>(t, `/strategy-drafts/${encodeURIComponent(id)}`, { signal }).then(parseDraftView);

export const discardDraft = (t: AccessToken, id: string): Promise<StrategyDraftView> =>
  authenticated<unknown>(t, `/strategy-drafts/${encodeURIComponent(id)}/discard`, { method: "POST" }).then(parseDraftView);

/** Starts a test of a version on paper money over a preset or custom window. It runs in the background; poll `getTest`. */
export const startTest = (
  t: AccessToken,
  versionId: string,
  body: {
    priceMode?: PriceMode;
    startingUsd: number;
    params: Record<string, ParamValue>;
    assets?: string[];
    /** An id from the served `testPeriods`. */
    period?: string;
    from?: string;
    to?: string;
  },
) =>
  authenticated<unknown>(t, `/strategies/versions/${encodeURIComponent(versionId)}/tests`, { method: "POST", body }).then(parseStrategyTest);

export const getTest = (t: AccessToken, id: string, signal?: AbortSignal) =>
  authenticated<unknown>(t, `/strategy-tests/${encodeURIComponent(id)}`, { signal }).then(parseStrategyTest);

/** The user's latest tests, newest first, without their full results. */
export const listTests = (t: AccessToken, signal?: AbortSignal, versionId?: string) =>
  authenticated<unknown>(t, `/strategy-tests${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ""}`, { signal }).then((raw) => {
    const tests = (raw as { tests?: unknown } | null)?.tests;
    if (!Array.isArray(tests)) throw new Error("Unexpected strategy tests");
    return tests.map(parseStrategyTest);
  });
