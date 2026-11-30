import type { CreateXCardResponse, XCard, XCardAction, XCardInterest } from "@/types/x-card";
import { apiRequest, buildApiUrl } from "./api-client";

type TokenGetter = () => Promise<string | null>;

async function authorization(getAccessToken: TokenGetter) {
  const token = await getAccessToken();
  if (!token) throw new Error("Sign in to make your card.");
  return { Authorization: `Bearer ${token}` };
}

export async function getMyXCard(getAccessToken: TokenGetter, signal?: AbortSignal) {
  return apiRequest<{ xLinked: boolean; card?: XCard }>("x-card/me", {
    cache: "no-store",
    signal,
    headers: await authorization(getAccessToken),
  });
}

/** Reads the linked X account's recent posts once. It can take a little while. */
export async function createXCard(getAccessToken: TokenGetter, ref?: string) {
  return apiRequest<CreateXCardResponse>("x-card", {
    method: "POST",
    cache: "no-store",
    body: ref ? { ref } : {},
    headers: await authorization(getAccessToken),
  });
}

/** The free card from three interests: no X read, so it's instant. */
export async function createInterestsCard(getAccessToken: TokenGetter, interests: XCardInterest[], ref?: string) {
  return apiRequest<CreateXCardResponse>("x-card/interests", {
    method: "POST",
    cache: "no-store",
    body: ref ? { interests, ref } : { interests },
    headers: await authorization(getAccessToken),
  });
}

/** Counts a share-button click. Fire and forget: it survives the page opening X. */
export function recordCardAction(id: string, action: XCardAction) {
  try {
    void fetch(buildApiUrl(`x-card/${encodeURIComponent(id)}/action`), {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => {});
  } catch {
    /* Counting is best effort. */
  }
}

export async function deleteXCard(getAccessToken: TokenGetter, id: string) {
  return apiRequest<{ ok: true }>(`x-card/${encodeURIComponent(id)}`, {
    method: "DELETE",
    cache: "no-store",
    headers: await authorization(getAccessToken),
  });
}
