import type {
  ParamValue,
  RunLimits,
  RunSummary,
  RunView,
  StrategiesResponse,
  VersionView,
} from "../lib/strategies";
import { parseDraftView, type StrategyDraftView } from "../lib/strategy-drafts";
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

export const listStrategies = (t: AccessToken, signal?: AbortSignal) =>
  authenticated<StrategiesResponse>(t, "/strategies", { signal });

export const getVersion = (t: AccessToken, id: string, signal?: AbortSignal) =>
  authenticated<VersionView>(t, `/strategies/versions/${encodeURIComponent(id)}`, { signal });

export const listRuns = (t: AccessToken, signal?: AbortSignal) =>
  authenticated<{ runs: RunSummary[] }>(t, "/strategy-runs", { signal });

export const getRun = (t: AccessToken, id: string, signal?: AbortSignal) =>
  authenticated<RunView>(t, `/strategy-runs/${encodeURIComponent(id)}`, { signal });

export const startRun = (
  t: AccessToken,
  body: { versionId: string; assets: string[]; params: Record<string, ParamValue>; limits: RunLimits },
) => authenticated<{ id: string }>(t, "/strategy-runs", { method: "POST", body });

export const setRunParams = (t: AccessToken, id: string, params: Record<string, ParamValue>) =>
  authenticated<{ ok: true }>(t, `/strategy-runs/${encodeURIComponent(id)}/params`, { method: "PUT", body: { params } });

export const setRunLimits = (t: AccessToken, id: string, limits: RunLimits) =>
  authenticated<{ ok: true }>(t, `/strategy-runs/${encodeURIComponent(id)}/limits`, { method: "PUT", body: { limits } });

export const runAction = (t: AccessToken, id: string, action: "pause" | "resume" | "end") =>
  authenticated<{ ok: true }>(t, `/strategy-runs/${encodeURIComponent(id)}/${action}`, { method: "POST" });

export const getDraft = (t: AccessToken, id: string, signal?: AbortSignal) =>
  authenticated<unknown>(t, `/strategy-drafts/${encodeURIComponent(id)}`, { signal }).then(parseDraftView);

export const discardDraft = (t: AccessToken, id: string): Promise<StrategyDraftView> =>
  authenticated<unknown>(t, `/strategy-drafts/${encodeURIComponent(id)}/discard`, { method: "POST" }).then(parseDraftView);
