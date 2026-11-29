import type { CreateXCardResponse, XCard } from "@/types/x-card";
import { apiRequest } from "./api-client";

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
export async function createXCard(getAccessToken: TokenGetter) {
  return apiRequest<CreateXCardResponse>("x-card", {
    method: "POST",
    cache: "no-store",
    headers: await authorization(getAccessToken),
  });
}

export async function deleteXCard(getAccessToken: TokenGetter, id: string) {
  return apiRequest<{ ok: true }>(`x-card/${encodeURIComponent(id)}`, {
    method: "DELETE",
    cache: "no-store",
    headers: await authorization(getAccessToken),
  });
}
