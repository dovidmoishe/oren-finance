"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight as ArrowUpRightIcon,
  Link as LinkIcon,
  Shield as ShieldIcon,
} from "lucide-react";

import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, formatDate } from "@/components/ui";
import { mcpApiOrigin } from "@/services/mcp-api-origin";
import { AgentClientLogo, agentClient } from "@/components/brand/agent-client";
import { TradeGrant } from "@/app/settings/mcp/trade-grant";
import { chatConnectionStatus, type TradingPermission } from "@/services/mcp-trading-status";
import { useI18n, type MessageKey } from "@/i18n/i18n";

type Connection = { clientKind?: string | null; nativeClient?: boolean; grantId: string; clientId: string; wallet: string; scopes: string; createdAt: string; tradeConsentExpiresAt?: string };

type Access = "chat" | "browser" | "read";

function accessLevel(scopes: string): Access {
  const permissions = scopes.split(/\s+/);
  if (permissions.includes("oren.trade.execute")) return "chat";
  if (permissions.includes("oren.trade.prepare")) return "browser";
  return "read";
}

const ACCESS_LABEL: Record<Access, MessageKey> = { chat: "connections.chatTrading", browser: "connections.browserReview", read: "connections.readOnly" };
const CHAT_STATUS_LABEL: Record<ReturnType<typeof chatConnectionStatus>, MessageKey> = {
  on: "connections.chatOn",
  paused: "connections.chatPaused",
  reconnect: "connections.chatReconnect",
  otherWallet: "connections.chatOtherWallet",
  unknown: "connections.chatUnknown",
};
const ACCESS_NOTE: Record<Access, MessageKey> = { chat: "connections.chatTradingNote", browser: "connections.browserReviewNote", read: "connections.readOnlyNote" };

export function AgentConnections({ connectionUid }: { connectionUid?: string } = {}) {
  const auth = useOrenAuth();
  return <ConnectionsContent connectionUid={connectionUid} key={`${auth.ready}:${auth.authenticated}:${auth.email ?? ""}:${auth.address ?? ""}:${auth.walletKind ?? ""}`} />;
}

function ConnectionsContent({ connectionUid }: { connectionUid?: string }) {
  const { authenticated, configured, ready, getAccessToken, open, email, address } = useOrenAuth();
  const [result, setResult] = useState<{ connections: Connection[]; error?: string; loading: boolean }>({ connections: [], loading: true });
  const [busy, setBusy] = useState<string>();
  const [revokeError, setRevokeError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [permission, setPermission] = useState<TradingPermission>();
  const [attempt, setAttempt] = useState(0);
  const apiOrigin = mcpApiOrigin();
  const { locale, timeZone, t } = useI18n();

  useEffect(() => {
    if (!ready || !authenticated || !apiOrigin) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (controller.signal.aborted) return;
        if (!token) throw new Error(t("connections.signInAgain"));
        const response = await fetch(`${apiOrigin}/oauth/connections`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error(t("connections.loadFailed"));
        const connections = await response.json() as Connection[];
        if (!controller.signal.aborted) setResult({ connections, loading: false });
      } catch (cause) {
        if (!controller.signal.aborted) setResult({ connections: [], loading: false, error: cause instanceof Error ? cause.message : t("connections.loadFailedShort") });
      }
    })();
    return () => controller.abort();
    // `t` only labels errors; a language change must not refetch connections.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authenticated, apiOrigin, getAccessToken, attempt]);

  async function revoke(grantId: string) {
    if (!apiOrigin || busy) return;
    setBusy(grantId);
    setRevokeError(undefined);
    setNotice(undefined);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error(t("connections.signInRevoke"));
      const response = await fetch(`${apiOrigin}/oauth/connections/${encodeURIComponent(grantId)}/revoke`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error(t("connections.revokeFailed"));
      setResult(current => ({ ...current, connections: current.connections.filter(item => item.grantId !== grantId) }));
      setNotice(t("connections.revoked"));
    } catch (cause) {
      setRevokeError(cause instanceof Error ? cause.message : t("connections.revokeFailedShort"));
    } finally { setBusy(undefined); }
  }

  return (
    <section aria-labelledby="settings-connections-title">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold" id="settings-connections-title">{t("connections.title")}</h2>
          <p className="mt-1 max-w-lg text-sm leading-6 text-muted">{t("connections.intro")}</p>
        </div>
        <Button href="/agents" size="sm">{t("connections.connect")} <ArrowUpRightIcon size={15} aria-hidden="true" /></Button>
      </div>
      {!ready ? (
        <div className="rounded-2xl border border-border bg-panel p-8 text-sm text-muted" role="status">{t("connections.loadingAccount")}</div>
      ) : !authenticated ? (
        <section className="rounded-2xl border border-border bg-panel px-6 py-10 sm:px-10">
          <ShieldIcon size={28} className="text-muted" aria-hidden="true" />
          <h2 className="mt-5 text-xl font-semibold">{t("connections.controlTitle")}</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{t("connections.controlBody")}</p>
          <Button className="mt-6" variant="primary" onClick={open} disabled={!configured}>{t("connections.signIn")}</Button>
          {!configured && <p className="mt-3 text-sm text-muted">{t("connections.signInUnavailable")}</p>}
        </section>
      ) : (
        <>
          <TradeGrant connectionUid={connectionUid} onPermissionChange={setPermission} />
          <section aria-labelledby="connected-apps-heading" className="mt-8 overflow-hidden rounded-2xl border border-border bg-panel">
            <div className="border-b border-border px-5 py-5 sm:px-6">
              <div className="flex items-center gap-2.5"><h2 id="connected-apps-heading" className="text-lg font-semibold">{t("connections.connectedApps")}</h2>{!result.loading && !result.error && apiOrigin && <span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted">{result.connections.length}</span>}</div>
              <p className="mt-1 text-sm text-muted">{email ? t("connections.connectionsFor", { email }) : t("connections.appsWithAccess")} {t("connections.revokeAnytime")}</p>
            </div>
            {!apiOrigin ? <p className="p-6 text-sm text-muted" role="status">{t("connections.unavailable")}</p> : result.loading ? <p className="p-6 text-sm text-muted" role="status">{t("connections.loading")}</p> : result.error ? (
              <div className="p-6"><p className="text-sm text-error" role="alert">{result.error}</p><Button className="mt-4" size="sm" onClick={() => { setResult({ connections: [], loading: true }); setAttempt(current => current + 1); }}>{t("connections.tryAgain")}</Button></div>
            ) : result.connections.length === 0 ? (
              <div className="px-6 py-10 text-center sm:py-14">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-background text-muted"><LinkIcon size={24} aria-hidden="true" /></span>
                <h3 className="mt-4 text-base font-semibold">{t("connections.firstTitle")}</h3>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">{t("connections.firstBody")}</p>
                <Button href="/agents" className="mt-5" size="sm">{t("connections.setupGuide")} <ArrowUpRightIcon size={15} aria-hidden="true" /></Button>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {result.connections.map((connection, index) => {
                  const access = accessLevel(connection.scopes);
                  const chatStatus = access === "chat" ? chatConnectionStatus(connection, permission, address) : undefined;
                  return (
                    <li key={connection.grantId} className="p-5 sm:p-6">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-asset-surface text-asset-foreground"><AgentClientLogo kind={connection.clientKind} size={24} /></span><div className="min-w-0"><h3 className="font-semibold">{agentClient(connection.clientKind)?.name ?? t("connections.connectionN", { n: index + 1 })}</h3><p className="mt-1 text-xs text-muted">{t("connections.connectedOn", { date: formatDate(connection.createdAt, locale, timeZone, t("common.notUpdated")) })}</p></div></div>
                        <span className={`rounded-full border border-border px-3 py-1 text-xs font-medium ${chatStatus === "on" ? "bg-success-surface text-success" : "bg-background"}`}>
                          {t(chatStatus ? CHAT_STATUS_LABEL[chatStatus] : ACCESS_LABEL[access])}
                        </span>
                      </div>
                      {connection.nativeClient && <p className="mt-3 text-xs text-muted">{t("connections.localNote")}</p>}
                      <p className="mt-4 text-sm text-muted">{t(chatStatus === "reconnect" ? "connections.chatReconnectNote" : ACCESS_NOTE[access])}</p>
                      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
                        <details className="min-w-0 flex-1 text-xs text-muted"><summary className="w-fit cursor-pointer rounded py-2 font-medium focus-visible:outline-2">{t("connections.details")}</summary><dl className="mt-2 grid gap-2 rounded-xl bg-background p-3"><div><dt className="font-medium text-foreground">{t("connections.clientId")}</dt><dd className="mt-1 break-all">{connection.clientId}</dd></div><div><dt className="font-medium text-foreground">{t("connections.grantId")}</dt><dd className="mt-1 break-all">{connection.grantId}</dd></div><div><dt className="font-medium text-foreground">{t("connections.wallet")}</dt><dd className="mt-1 break-all">{connection.wallet}</dd></div><div><dt className="font-medium text-foreground">{t("connections.permissions")}</dt><dd className="mt-1 break-all">{connection.scopes}</dd></div></dl></details>
                        <Button size="sm" disabled={!!busy} aria-label={t("connections.revokeAria", { name: agentClient(connection.clientKind)?.name ?? t("connections.agent"), n: index + 1 })} onClick={() => void revoke(connection.grantId)}>{busy === connection.grantId ? t("connections.revoking") : t("connections.revoke")}</Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {revokeError && <p className="mt-4 text-sm text-error" role="alert">{revokeError}</p>}
          {notice && <p className="mt-4 text-sm" role="status">{notice}</p>}
          <p className="mt-5 flex items-start gap-2 px-1 text-xs leading-relaxed text-muted"><ShieldIcon className="mt-0.5 shrink-0" size={15} aria-hidden="true" />{t("connections.separateNote")}</p>
        </>
      )}
    </section>
  );
}
