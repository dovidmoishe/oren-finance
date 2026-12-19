"use client";

import { Send } from "lucide-react";
import { Button } from "@/components/ui";
import { useTelegramLink } from "@/hooks/queries/telegram";
import { useT } from "@/i18n/i18n";

/** One quiet row: connect a Telegram chat to control agents, or disconnect it. Hidden while Telegram is off. */
export function TelegramSettings({ userId, getAccessToken }: {
  userId: string;
  getAccessToken: () => Promise<string | null>;
}) {
  const t = useT();
  const { link, connect, disconnect, waiting, expired } = useTelegramLink(userId, getAccessToken);
  if (!link.data?.enabled) return null;
  const { linked, username } = link.data;
  const failed = connect.isError || disconnect.isError;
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
    </div>
  );
}
