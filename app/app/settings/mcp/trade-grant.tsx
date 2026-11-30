"use client";

import { useCallback, useEffect, useState } from "react";
import { Shield as ShieldIcon } from "lucide-react";

import { TradeGrantEditor } from "./trade-grant-editor";
import { ConnectionNextStep } from "./connection-next-step";
import { useOrenAuth } from "@/components/auth/auth-context";
import { mcpApiOrigin } from "@/services/mcp-api-origin";
import { validateGrantPermission, validateTrustedTradeSigner, type GrantSettings } from "@/services/mcp-grant-authorization";
import type { GrantSpendLimits } from "@/services/mcp-grant-settings";
import { MessageKeyError, useI18n, useShownMessage, shownFromUnknown, shownKey, type ShownMessage } from "@/i18n/i18n";
import { tradingStatus, type TradingPermission } from "@/services/mcp-trading-status";
import { Button, formatDateTime } from "@/components/ui";

type PendingGrant = {
  delegationId: string;
  wallet: string;
  signerId: string;
  policyId: string;
  perTradeUsd: string;
  dailyUsd: string;
  maxSlippageBps: number;
  allowSell: boolean;
  expiresAt: string | null;
};
type GrantState = TradingPermission & {
  maxDurationHours?: number;
  untilRevoked?: boolean;
  spendLimits?: GrantSpendLimits;
  sellAvailable?: boolean;
  pendingGrant?: PendingGrant;
  delegationId?: string;
  perTradeUsd?: string;
  dailyUsd?: string;
  usedTodayUsd?: string;
  maxSlippageBps?: number;
  sides?: string[];
  expiresAt?: string | null;
};

export function TradeGrant({ connectionUid, onPermissionChange }: {
  connectionUid?: string;
  onPermissionChange?: (permission: TradingPermission | undefined) => void;
}) {
  const auth = useOrenAuth();
  const { authenticated, ready, getAccessToken } = auth;
  const apiOrigin = mcpApiOrigin();
  const { locale, timeZone, t } = useI18n();
  const trustedSigner = {
    signerId: process.env.NEXT_PUBLIC_MCP_SIGNER_QUORUM_ID ?? "",
    policyId: process.env.NEXT_PUBLIC_MCP_SIGNER_POLICY_ID ?? "",
  };
  const [grant, setGrant] = useState<GrantState>();
  const [revokeAcknowledged, setRevokeAcknowledged] = useState(false);
  const [cleanupWallet, setCleanupWallet] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownMessage>();
  const [notice, setNotice] = useState<ShownMessage>();
  const [showEditor, setShowEditor] = useState(Boolean(connectionUid));
  const externalWallet = auth.walletKind === "external";
  const status = tradingStatus(externalWallet ? undefined : grant, auth.address);
  const pending = grant?.pendingGrant;
  const errorText = useShownMessage(error);
  const noticeText = useShownMessage(notice);

  const refresh = useCallback(async () => {
    if (!apiOrigin || !authenticated || !auth.address || auth.walletKind !== 'embedded') return;
    const token = await getAccessToken();
    if (!token) throw new MessageKeyError("grant.signInAgain");
    const response = await fetch(`${apiOrigin}/mcp/delegation`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!response.ok)
      throw new MessageKeyError("grant.loadFailed");
    const value = (await response.json()) as GrantState;
    if ((value.wallet ?? value.pendingGrant?.wallet ?? auth.address) !== auth.address)
      throw new MessageKeyError("grant.loadFailed");
    setGrant(value);
  }, [apiOrigin, authenticated, getAccessToken, auth.address, auth.walletKind]);

  useEffect(() => {
    if (!ready || !authenticated) return;
    void (async () => {
      try {
        await refresh();
      } catch {
        setError(shownKey("grant.loadFailed"));
      }
    })();
  }, [ready, authenticated, refresh]);

  useEffect(() => {
    onPermissionChange?.(auth.walletKind === 'external' ? undefined : grant);
  }, [auth.walletKind, grant, onPermissionChange]);

  async function loadPermission() {
    setError(undefined);
    try {
      await refresh();
    } catch (cause) {
      setError(shownFromUnknown(cause, "grant.loadFailed"));
    }
  }

  async function post<T>(
    path: string,
    body: Record<string, unknown>,
  ): Promise<T> {
    if (!apiOrigin) throw new MessageKeyError("grant.unavailable");
    const token = await auth.getAccessToken();
    if (!token) throw new MessageKeyError("grant.signInAgain");
    const response = await fetch(`${apiOrigin}/mcp/delegation/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: unknown;
      } | null;
      const code =
        typeof body?.error === "string" && /^[a-z_]{1,40}$/.test(body.error)
          ? `, ${body.error}`
          : "";
      if (body?.error === "grant_duration_unavailable") {
        await refresh().catch(() => undefined);
        throw new MessageKeyError("grant.checkLimits");
      }
      throw new MessageKeyError("grant.verifyFailed", { status: response.status, code });
    }
    return response.json() as Promise<T>;
  }

  async function prepare(settings: GrantSettings) {
    if (busy || !auth.address) return;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const authorization = await ownerAuthorization("prepare", settings);
      const saved = await post<PendingGrant>("prepare", { settings, authorization });
      if (saved.wallet !== auth.address)
        throw new MessageKeyError("grant.walletChanged");
      validateTrustedTradeSigner(saved, trustedSigner);
      setGrant(current => ({ ...current, enabled: false, pendingGrant: saved }));
    } catch (cause) {
      setError(shownFromUnknown(cause, "grant.prepareFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function ownerAuthorization(action: "prepare" | "activate" | "revoke",
    review: GrantSettings | PendingGrant | { delegationId: string }) {
    if (!auth.address) throw new MessageKeyError("grant.selectWallet");
    if (action !== "revoke") validateTrustedTradeSigner(trustedSigner, trustedSigner);
    const request = action === "prepare" ? { action, settings: review, ...trustedSigner }
      : { action, delegationId: (review as { delegationId: string }).delegationId };
    const { message } = await post<{ message: string }>("authorization", request);
    validateGrantPermission(message, auth.address, process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "", action, review, trustedSigner);
    const signature = await auth.signTradePermission(auth.address, message);
    return { message, signature };
  }

  async function addSigner() {
    if (!pending || busy || pending.wallet !== auth.address) return;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      validateTrustedTradeSigner(pending, trustedSigner);
      const authorization = await ownerAuthorization("activate", pending);
      await auth.addTradeSigner(
        pending.wallet,
        pending.signerId,
        pending.policyId,
      );
      await post("activate", { delegationId: pending.delegationId, authorization });
      await refresh();
      setNotice(shownKey("grant.active"));
    } catch (cause) {
      setError(shownFromUnknown(cause, "grant.activateFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function verifySigner() {
    if (!pending || busy || pending.wallet !== auth.address) return;
    setBusy(true);
    setError(undefined);
    try {
      const authorization = await ownerAuthorization("activate", pending);
      await post("activate", { delegationId: pending.delegationId, authorization });
      await refresh();
      setNotice(shownKey("grant.verified"));
    } catch (cause) {
      setError(shownFromUnknown(cause, "grant.signerVerifyFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    const targetId = grant?.delegationId ?? pending?.delegationId;
    const targetWallet = grant?.wallet ?? pending?.wallet;
    if (!targetId || !targetWallet || targetWallet !== auth.address || busy || !revokeAcknowledged) return;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const authorization = await ownerAuthorization("revoke", { delegationId: targetId });
      await post("revoke", { delegationId: targetId, authorization });
      setCleanupWallet(targetWallet);
      setGrant({ enabled: false, canEnroll: false });
      setShowEditor(grant?.reenrollmentRequired === true || Boolean(connectionUid));
    } catch (cause) {
      setError(shownFromUnknown(cause, "grant.revokeGateFailed"));
      setBusy(false);
      return;
    }
    try {
      await auth.removeTradeSigners(targetWallet);
      setCleanupWallet(undefined);
      await refresh();
      setNotice(shownKey("grant.revokedAll"));
    } catch (cause) {
      setError(shownFromUnknown(cause, "grant.removalRetry"));
      setNotice(shownKey("grant.gateDisabled"));
    } finally {
      setBusy(false);
      setRevokeAcknowledged(false);
    }
  }

  async function retrySignerRemoval() {
    if (!cleanupWallet || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await auth.removeTradeSigners(cleanupWallet);
      setCleanupWallet(undefined);
      await refresh();
      setNotice(shownKey("grant.signersRemoved"));
    } catch (cause) {
      setError(shownFromUnknown(cause, "grant.removalFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (!auth.authenticated) return null;
  const canRevoke = status === "on" || status === "renew";
  const statusMessage = externalWallet ? "grant.statusUnavailable" :
    cleanupWallet ? "grant.statusOff" :
    status === "pending" ? "grant.statusPending" :
    status === "on" ? (grant?.executionAvailable === false ? "grant.statusUnavailable" : "grant.statusOn") :
    status === "renew" ? "grant.statusRenew" :
    status === "off" ? "grant.statusOff" :
    status === "unavailable" || !apiOrigin ? "grant.statusUnavailable" :
    error ? "grant.statusUnknown" : "grant.statusChecking";

  return (
    <section id="chat-trading" aria-labelledby="chat-trading-title" className="trade-grant-card scroll-mt-6">
      <div className="trade-grant-heading">
        <span className="trade-grant-heading-icon"><ShieldIcon size={22} strokeWidth={1.5} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 id="chat-trading-title">{t("grant.title")}</h2>
            <span role="status" className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              statusMessage === "grant.statusOn" ? "bg-success-surface text-success" :
              statusMessage === "grant.statusRenew" ? "bg-warning-surface text-warning" : "bg-panel-subtle text-foreground"
            }`}>{t(statusMessage)}</span>
          </div>
          <p>{t("grant.intro")}</p>
        </div>
      </div>
      {externalWallet && <p className="mt-4 text-sm text-muted">{t("walletAuth.manualTrading")}</p>}
      {status === "renew" && <p className="mt-4 text-sm">
        {t("grant.renew")}
      </p>}
      {status === "on" && grant && (
        <div className="mt-5 text-sm">
          <p>{t("grant.allowed", { sides: (grant.sides ?? []).map((side) => side === "buy" ? t("grant.sideBuy") : side === "sell" ? t("grant.sideSell") : side).join(t("grant.and")) })}</p>
          <p>
            {t("grant.limits", { perTrade: grant.perTradeUsd ?? "", daily: grant.dailyUsd ?? "", used: grant.usedTodayUsd ?? "" })}
          </p>
          <p>{t("grant.maxSlippage", { percent: (grant.maxSlippageBps ?? 0) / 100 })}</p>
          <p>
            {grant.expiresAt === null ? t("grant.untilRevoked") : t("grant.expires", {
              date: grant.expiresAt
                ? formatDateTime(grant.expiresAt, locale, timeZone, t("common.unknown"))
                : t("grant.unknown"),
            })}
          </p>
        </div>
      )}
      {canRevoke && (
        <details className={status === "renew" ? "mt-4 text-sm" : "mt-5 border-t border-border pt-3 text-sm"}>
          <summary className={status === "renew"
            ? "trade-grant-primary inline-flex cursor-pointer focus-visible:outline-2"
            : "w-fit cursor-pointer rounded font-medium focus-visible:outline-2"
          }>{t(status === "renew" ? "grant.renewAction" : "grant.turnOff")}</summary>
          <p className="mt-3 text-muted">{t("grant.privyRemoves")}</p>
          <label className="mt-3 flex items-start gap-2">
            <input
              className="mt-1"
              type="checkbox"
              checked={revokeAcknowledged}
              onChange={(event) => setRevokeAcknowledged(event.target.checked)}
            />
            <span>{t("grant.understand")}</span>
          </label>
          <Button
            className="mt-3 whitespace-normal"
            variant={status === "renew" ? "primary" : "secondary"}
            disabled={busy || !revokeAcknowledged || !grant?.delegationId || grant.wallet !== auth.address}
            onClick={() => void revoke()}
          >
            {busy ? t("grant.revoking") : status === "renew" ? t("grant.confirmRenew") : t("grant.turnOff")}
          </Button>
        </details>
      )}
      {cleanupWallet && (
        <div className="mt-5 text-sm">
          <p className="break-all">
            {t("grant.cleanup", { wallet: cleanupWallet })}
          </p>
          <button
            className="mt-3 rounded-xl border border-border px-4 py-2 disabled:opacity-50"
            type="button"
            disabled={busy || cleanupWallet !== auth.address}
            onClick={() => void retrySignerRemoval()}
          >
            {t("grant.retryRemoval")}
          </button>
        </div>
      )}
      {status === "pending" && pending && (
        <div className="mt-5 text-sm">
          <p className="break-all">
            {t("grant.reviewFor", { wallet: pending.wallet })}
          </p>
          <p>
            {t("grant.pendingSummary", {
              sides: pending.allowSell ? t("grant.buyAndSell") : t("grant.buyOnly"),
              perTrade: pending.perTradeUsd,
              daily: pending.dailyUsd,
              slippage: pending.maxSlippageBps / 100,
            })}
          </p>
          <p>{pending.expiresAt === null ? t("grant.untilRevoked") : t("grant.expires", {
            date: formatDateTime(pending.expiresAt, locale, timeZone, t("common.unknown")),
          })}</p>
          <p className="mt-2 text-muted">
            {t("grant.signerNote", { signer: pending.signerId, policy: pending.policyId })}
          </p>
          <button
            className="mt-4 rounded-xl bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
            type="button"
            disabled={busy || pending.wallet !== auth.address}
            onClick={() => void addSigner()}
          >
            {t("grant.confirmActivate")}
          </button>
          <button
            className="ml-3 mt-4 rounded-xl border border-border px-4 py-2 disabled:opacity-50"
            type="button"
            disabled={busy || pending.wallet !== auth.address}
            onClick={() => void verifySigner()}
          >
            {t("grant.alreadyAdded")}
          </button>
          <p className="mt-3 text-muted">
            {t("grant.cancelNote")}
          </p>
          <label className="mt-2 flex gap-2">
            <input
              type="checkbox"
              checked={revokeAcknowledged}
              onChange={(event) => setRevokeAcknowledged(event.target.checked)}
            />
            <span>{t("grant.understand")}</span>
          </label>
          <button
            className="mt-2 rounded-xl border border-border px-4 py-2 disabled:opacity-50"
            type="button"
            disabled={busy || !revokeAcknowledged}
            onClick={() => void revoke()}
          >
            {t("grant.cancelGrant")}
          </button>
        </div>
      )}
      {status === "off" && !pending && !showEditor && (
        <Button className="mt-4" variant="primary" onClick={() => setShowEditor(true)}>{t("grant.turnOn")}</Button>
      )}
      {status === "off" && !pending && showEditor && grant && (
        <TradeGrantEditor key={`${grant.sellAvailable}:${grant.maxDurationHours}:${grant.untilRevoked}`} sellAvailable={grant.sellAvailable === true} maxDurationHours={grant.maxDurationHours ?? 24} untilRevoked={grant.untilRevoked === true} busy={busy}
          spendLimits={grant.spendLimits} signerConfigured={Boolean(trustedSigner.signerId && trustedSigner.policyId)} onReview={prepare} />
      )}
      {status === "unavailable" && !cleanupWallet && (
        <p className="mt-4 text-sm text-muted">
          {t("grant.notAvailable")}
        </p>
      )}
      {!externalWallet && !apiOrigin && <p className="mt-4 text-sm text-muted" role="status">{t("grant.settingsUnavailable")}</p>}

      {statusMessage === "grant.statusOn" && connectionUid && <ConnectionNextStep uid={connectionUid} />}
      {!externalWallet && errorText && (
        <div className="mt-4">
          <p className="text-sm text-error" role="alert">{errorText}</p>
          {apiOrigin && !grant && <Button className="mt-3" size="sm" onClick={() => void loadPermission()}>{t("connections.tryAgain")}</Button>}
        </div>
      )}
      {!externalWallet && noticeText && (
        <p className="mt-4 text-sm" role="status">
          {noticeText}
        </p>
      )}
    </section>
  );
}
