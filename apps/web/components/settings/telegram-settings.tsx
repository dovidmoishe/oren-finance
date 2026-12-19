"use client";

import { Send } from "lucide-react";
import Link from "next/link";
import { Button, formatDate } from "@/components/ui";
import { useTelegramLink } from "@/hooks/queries/telegram";
import { useI18n } from "@/i18n/i18n";

/**
 * One quiet row: connect a Telegram chat to chat with Oren and run agents, or
 * disconnect it. Once linked, a second line says how trades from the chat are
 * authorized and switches signing in chat on or off. Hidden while Telegram is off.
 */
export function TelegramSettings({ userId, getAccessToken }: {
  userId: string;
  getAccessToken: () => Promise<string | null>;
}) {
  const { t, locale, timeZone } = useI18n();
  const { link, connect, disconnect, trading, needsGrant, waiting, expired } = useTelegramLink(userId, getAccessToken);
  if (!link.data?.enabled) return null;
  const { linked, username } = link.data;
  const signing = linked ? link.data.trading : undefined;
  const failed = connect.isError || disconnect.isError || (trading.isError && !needsGrant);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-border p-4 @lg:px-5">
      <Send aria-hidden="true" className="size-4 shrink-0 text-muted" strokeWidth={1.5} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{t("telegram.title")}</p>
        <p className="mt-0.5 text-sm text-muted" role="status">
          {linked
            ? username ? t("telegram.linkedAs", { username }) : t("telegram.linked")
            : t(waiting ? "telegram.waiting" : expired ? "telegram.expired" : "telegram.detail")}
        </p>
        {failed && <p className="mt-1 text-sm text-negative" role="alert">{t("telegram.error")}</p>}
      </div>
      {linked ? (
        <Button type="button" size="sm" variant="secondary" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
          {t("telegram.disconnect")}
        </Button>
      ) : (
        <Button type="button" size="sm" variant="secondary" disabled={connect.isPending} onClick={() => connect.mutate()}>
          {t("telegram.connect")}
        </Button>
      )}
      {signing && (
        <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 @lg:pl-8">
          <p className="min-w-0 flex-1 text-sm text-muted" role="status">
            {needsGrant ? (
              <>
                {t("telegram.trading.needsGrant")}{" "}
                <Link href="/settings/mcp#chat-trading" className="text-foreground underline underline-offset-4">
                  {t("telegram.trading.setUpGrant")}
                </Link>
              </>
            ) : signing.enabled ? (
              t("telegram.trading.on", { date: formatDate(signing.until, locale, timeZone, t("common.unknown")) })
            ) : (
              t("telegram.trading.off")
            )}
          </p>
          <Button type="button" size="sm" variant="secondary" disabled={trading.isPending} onClick={() => trading.mutate(!signing.enabled)}>
            {t(signing.enabled ? "telegram.trading.disable" : "telegram.trading.enable")}
          </Button>
        </div>
      )}
    </div>
  );
}
