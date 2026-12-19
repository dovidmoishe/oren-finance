"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { queryKeys } from "@/lib/query/keys";
import { ApiError } from "@/services/api-client";
import { createTelegramLinkCode, deleteTelegramLink, getTelegramLink, setTelegramTrading } from "@/services/telegram-service";

type TokenProvider = () => Promise<string | null>;

/** How often the row checks for the link while the user is pressing Start in Telegram. */
const WAITING_POLL_MS = 3_000;

/**
 * The account's Telegram link, and the actions on it. Connect opens the bot
 * in a new tab with a fresh code, then checks until the chat is linked or the
 * code expires.
 */
export function useTelegramLink(userId: string, getAccessToken: TokenProvider) {
  const client = useQueryClient();
  const key = queryKeys.account.telegram(userId);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const [expired, setExpired] = useState(false);
  // The code stops working at its expiry; stop waiting then and ask for a new one.
  useEffect(() => {
    if (waitUntil === null) return;
    const timer = setTimeout(() => {
      setWaitUntil(null);
      setExpired(true);
    }, Math.max(0, waitUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [waitUntil]);
  const link = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getTelegramLink(getAccessToken, signal),
    refetchInterval: (query) =>
      waitUntil !== null && !query.state.data?.linked && Date.now() < waitUntil ? WAITING_POLL_MS : false,
  });
  const connect = useMutation({
    mutationFn: async () => {
      // Opened inside the click, so a popup blocker allows it; pointed at Telegram once the code is ready.
      const tab = window.open("", "_blank");
      if (tab) tab.opener = null;
      try {
        const code = await createTelegramLinkCode(getAccessToken);
        if (tab) tab.location.href = code.url;
        else window.location.assign(code.url);
        return code;
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
    retry: false,
    onSuccess: (code) => {
      setExpired(false);
      setWaitUntil(Date.parse(code.expiresAt));
    },
  });
  const disconnect = useMutation({
    mutationFn: () => deleteTelegramLink(getAccessToken),
    retry: false,
    onSuccess: () => {
      setWaitUntil(null);
      setExpired(false);
      client.setQueryData(key, { enabled: true, linked: false });
    },
  });
  const trading = useMutation({
    mutationFn: (on: boolean) => setTelegramTrading(getAccessToken, on),
    retry: false,
    onSuccess: (status) => client.setQueryData(key, status),
  });
  const linked = !!link.data?.linked;
  return {
    link,
    connect,
    disconnect,
    trading,
    /** Turning on signing in chat was refused: there is no active signing grant yet. */
    needsGrant: trading.error instanceof ApiError && trading.error.status === 409,
    waiting: waitUntil !== null && !linked,
    expired: expired && !linked,
  };
}
