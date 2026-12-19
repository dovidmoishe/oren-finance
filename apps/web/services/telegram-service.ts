import type { TelegramLinkCode, TelegramLinkStatus, TelegramUnlinkResponse } from "@oren/contracts/telegram";
import { z } from "zod";
import { apiRequest } from "./api-client";

/** Defined in packages/contracts; each schema below is pinned to its contract type. */
export type { TelegramLinkCode, TelegramLinkStatus };

const statusSchema = z.object({
  enabled: z.boolean(),
  linked: z.boolean(),
  username: z.string().optional(),
  trading: z.object({ enabled: z.boolean(), until: z.string().optional() }).optional(),
}) satisfies z.ZodType<TelegramLinkStatus>;

const codeSchema = z.object({
  url: z.url({ protocol: /^https$/, hostname: /^t\.me$/ }),
  expiresAt: z.string(),
}) satisfies z.ZodType<TelegramLinkCode>;

const unlinkSchema = z.object({ linked: z.literal(false) }) satisfies z.ZodType<TelegramUnlinkResponse>;

type AccessToken = () => Promise<string | null>;

async function authenticated<T>(
  getAccessToken: AccessToken,
  schema: z.ZodType<T>,
  path: string,
  init: { method?: "GET" | "POST" | "DELETE"; signal?: AbortSignal } = {},
): Promise<T> {
  const token = await getAccessToken();
  init.signal?.throwIfAborted();
  if (!token) throw new Error("Sign in to manage Telegram");
  const body = await apiRequest<unknown>(`telegram/${path}`, {
    ...init,
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
  });
  return schema.parse(body);
}

/** Whether Telegram is on, and the signed-in account's linked chat. */
export function getTelegramLink(getAccessToken: AccessToken, signal?: AbortSignal) {
  return authenticated(getAccessToken, statusSchema, "link", { signal });
}

/** A single-use t.me link that links the chat it is opened in. */
export function createTelegramLinkCode(getAccessToken: AccessToken) {
  return authenticated(getAccessToken, codeSchema, "link-code", { method: "POST" });
}

export function deleteTelegramLink(getAccessToken: AccessToken) {
  return authenticated(getAccessToken, unlinkSchema, "link", { method: "DELETE" });
}

/**
 * Lets Oren sign trades in the linked chat under the signing grant, for 7
 * days, or goes back to approving each one in Oren. Turning it on answers 409
 * without an active signing grant.
 */
export function setTelegramTrading(getAccessToken: AccessToken, on: boolean) {
  return authenticated(getAccessToken, statusSchema, "trading", { method: on ? "POST" : "DELETE" });
}
