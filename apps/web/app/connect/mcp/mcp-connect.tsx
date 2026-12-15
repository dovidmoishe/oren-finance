'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useOrenAuth } from '@/components/auth/auth-context';
import Link from 'next/link';
import Image from 'next/image';
import {
  ChevronRight as ChevronRightIcon,
  ChartLine as ChartLineIcon,
  Shield as ShieldIcon,
  Wallet as WalletIcon,
  Monitor as MonitorIcon,
  SquareTerminal as SquareTerminalIcon,
} from "lucide-react";

import { OrenLogo } from '@/components/brand/oren-logo';
import { mcpApiOrigin } from '@/services/mcp-api-origin';
import { getMcpDelegation, getOAuthInteraction, submitOAuthInteraction } from '@/services/mcp-service';
import { queryKeys } from '@/lib/query/keys';
import { mcpConnector, mcpConnectorForKind } from '@/services/mcp-connector';
import { mcpEnrollmentLinks } from '@/services/mcp-enrollment-flow';
import { tradingStatus } from '@/services/mcp-trading-status';
import { useI18n } from '@/i18n/i18n';
import { formatDateTime, formatNumber } from '@/components/ui';
import { consentAttributionHeader } from '@/components/growth/growth-collector';

/** OAuth consent uses Oren's existing Privy sign-in dialog. */
export function McpConnect({ uid }: { uid: string }) {
  const { authenticated, address, walletKind } = useOrenAuth();
  return <McpConnection key={`${uid}:${authenticated}:${address ?? ""}:${walletKind}`} uid={uid} />;
}

function McpConnection({ uid }: { uid: string }) {
  const auth = useOrenAuth();
  const { locale, timeZone, t } = useI18n();
  const { authenticated, getAccessToken } = auth;
  const [actionError, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [allowExecute, setAllowExecute] = useState(false);
  const [allowNativeClient, setAllowNativeClient] = useState(false);
  const apiOrigin = mcpApiOrigin();
  const interactionQuery = useQuery({
    queryKey: queryKeys.mcp.interaction(uid),
    queryFn: ({ signal }) => getOAuthInteraction(uid, signal),
    enabled: Boolean(uid && apiOrigin),
    staleTime: Infinity,
  });
  const details = interactionQuery.data;
  const error = actionError ?? (interactionQuery.isError ? t('mcpConnect.expired') : undefined);
  const settingsHref = `${mcpEnrollmentLinks(uid).settings}#chat-trading`;
  const requestsExecute = details?.scope.split(/\s+/).includes('oren.trade.execute') ?? false;
  const needsNativeConsent = details?.requiresNativeConsent === true;
  const connector = mcpConnectorForKind(details?.clientKind) ?? mcpConnector(details?.callbackUrl);
  const appName = connector?.name ?? t('mcpConnect.yourApp');
  const scopes = details?.scope.split(/\s+/) ?? [];
  // Only the Oren Terminal is granted the agent; other apps asking for it connect without it.
  const grantsAgent = scopes.includes('oren.agent') && details?.clientKind === 'terminal';
  const unavailable = !uid || !apiOrigin;
  const requiresEmbeddedWallet = authenticated && auth.walletKind === 'external';
  const embeddedWallet = authenticated && auth.walletKind === 'embedded' ? auth.address : undefined;
  const delegationQuery = useQuery({
    queryKey: queryKeys.mcp.delegation(embeddedWallet ?? ''),
    queryFn: async ({ signal }) => {
      const token = await getAccessToken();
      if (!token) throw new Error('Sign in again to view your trading limits.');
      const value = await getMcpDelegation(token, signal);
      if (tradingStatus(value, embeddedWallet) === 'unknown') throw new Error('Wallet changed.');
      return value;
    },
    enabled: Boolean(requestsExecute && embeddedWallet && apiOrigin),
    staleTime: 0,
  });
  const delegation = delegationQuery.data;
  const delegationError = delegationQuery.isError && !delegationQuery.isFetching ? t('mcpConnect.permissionCheckFailed') : undefined;
  const permissionStatus = tradingStatus(delegation, auth.address);
  const status = permissionStatus === 'on' && delegation?.executionAvailable === false ? 'unavailable' : permissionStatus;
  const delegationId = status === 'on' ? delegation?.delegationId : undefined;

  function resumeInteraction({ redirect: target }: { redirect?: string }) {
    const redirect = new URL(target ?? '');
    if (redirect.origin !== apiOrigin || !redirect.pathname.startsWith('/oauth/'))
      throw new Error(t('mcpConnect.invalidRedirect'));
    window.location.assign(redirect.href);
  }

  async function refuse() {
    if (!apiOrigin || !uid) return;
    setBusy(true);
    try {
      resumeInteraction(await submitOAuthInteraction(uid, { 'X-Oren-Consent-Decision': 'deny', ...consentAttributionHeader() }));
    } catch {
      setError(t('mcpConnect.cancelFailed'));
      setBusy(false);
    }
  }

  async function authorize() {
    if (!apiOrigin || !uid || !details || !embeddedWallet || (needsNativeConsent && !allowNativeClient) || (requestsExecute && (!allowExecute || !delegationId))) return;
    setBusy(true);
    setError(undefined);
    try {
      const token = await auth.getAccessToken();
      if (!token) throw new Error(t('mcpConnect.sessionExpired'));
      const body = await submitOAuthInteraction(uid, {
        Authorization: `Bearer ${token}`,
        ...consentAttributionHeader(),
        ...(needsNativeConsent && allowNativeClient ? { 'X-Oren-Native-Client-Consent': 'true' } : {}),
        ...(requestsExecute && delegationId ? { 'X-Oren-Trade-Execute-Consent': 'true', 'X-Oren-Delegation-Id': delegationId } : {}),
      }).catch(() => { throw new Error(t('mcpConnect.authorizeFailed')); });
      resumeInteraction(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('mcpConnect.connectFailed'));
      setBusy(false);
    }
  }

  return (
    <main className="mcp-connect-page">
      <section aria-labelledby="connection-title" className="mcp-connect-card">
        <div aria-hidden="true" className="flex items-center justify-center [gap:16px] [margin:0_0_28px]">
          <div className="mcp-connect-logo-tile"><OrenLogo size={52} /></div>
          <div className="mcp-connect-connector"><span /><span /><span /></div>
          <div className={`mcp-connect-logo-tile ${connector?.name === 'Claude' ? "mcp-connect-claude-tile" : ''}`}>
            {connector ? <Image alt="" src={connector.logo} width={37} height={37} /> : <MonitorIcon size={32} />}
          </div>
        </div>
        <header className="mcp-connect-heading">
          <h1 id="connection-title">{details ? t('mcpConnect.titleForApp', { app: appName }) : t('mcpConnect.title')}</h1>
          {!auth.authenticated && <p>{t('mcpConnect.signInToContinue')}</p>}
        </header>
        {!details && !error && !unavailable && <p className="mcp-connect-loading" role="status">{t('mcpConnect.loading')}</p>}
        {details && <>
          <div className="[margin-top:26px] [padding-top:4px] [border-top:1px_solid_var(--border)]">
            {scopes.includes('oren.read') && <div className="mcp-connect-permission">
              <ChartLineIcon size={20} />
              <div><h3>{t('mcpConnect.scopeRead')}</h3></div>
            </div>}
            {scopes.includes('oren.trade.prepare') && <div className="mcp-connect-permission">
              <WalletIcon size={20} />
              <div><h3>{t('mcpConnect.scopePrepare')}</h3></div>
            </div>}
            {grantsAgent && <div className="mcp-connect-permission">
              <SquareTerminalIcon size={20} />
              <div><h3>{t('mcpConnect.scopeAgent')}</h3></div>
            </div>}
            {requestsExecute && <div className="mcp-connect-permission">
              <ShieldIcon size={20} />
              <div><h3>{t('mcpConnect.scopeExecute')}</h3></div>
            </div>}
            {!requestsExecute && <p className="mcp-connect-review-note">{t('mcpConnect.reviewNote')}</p>}
          </div>
          {needsNativeConsent ? <div className="mcp-connect-notice">
            <h2>{t('mcpConnect.confirmApp')}</h2>
            <p>{t('mcpConnect.cannotVerify')}</p>
            <p className="[overflow-wrap:anywhere]">{details.callbackUrl}</p>
            <label className="mcp-connect-checkbox">
            <input checked={allowNativeClient} className="mt-1" onChange={(event) => setAllowNativeClient(event.target.checked)} type="checkbox" />
            <span>{t('mcpConnect.trustApp')}</span>
            </label>
          </div> : <p className="mcp-connect-destination">{t.rich('mcpConnect.connectingTo', { destination: details.callbackDestination, strong: (chunks) => <strong>{chunks}</strong> })}</p>}
          {requestsExecute && status === 'on' && delegation && <div className="mcp-connect-notice">
            <h2>{t('mcpConnect.limitsTitle')}</h2>
            <dl className="mcp-connect-limits">
              <div><dt>{t('mcpConnect.perTrade')}</dt><dd>${delegation.perTradeUsd}</dd></div>
              <div><dt>{t('mcpConnect.rolling24h')}</dt><dd>${delegation.dailyUsd}</dd></div>
              <div><dt>{t('mcpConnect.usedInWindow')}</dt><dd>${delegation.usedTodayUsd}</dd></div>
              <div><dt>{t('mcpConnect.allowedTrades')}</dt><dd>{delegation.sides?.join(' and ')}</dd></div>
              <div><dt>{t('mcpConnect.priceTolerance')}</dt><dd>{delegation.maxSlippageBps == null ? t('mcpConnect.unavailable') : `${formatNumber(delegation.maxSlippageBps / 100, locale, 2)}%`}</dd></div>
              <div><dt>{t('mcpConnect.permission')}</dt><dd>{delegation.expiresAt === null ? t("grant.untilRevoked") : delegation.expiresAt ? formatDateTime(delegation.expiresAt, locale, timeZone, t("common.unknown")) : t("common.unknown")}</dd></div>
            </dl>
            <label className="mcp-connect-checkbox">
            <input checked={allowExecute} className="mt-1" onChange={(event) => setAllowExecute(event.target.checked)} type="checkbox" />
            <span>{t('mcpConnect.allowExecute', { app: appName })}</span>
            </label>
          </div>}
          {requestsExecute && status === 'renew' && <div className="mcp-connect-notice">
            <h2>{t('mcpConnect.renewTitle')}</h2>
            <p>{t('mcpConnect.renewBody')}</p>
            <Link className="mcp-connect-primary" href={settingsHref}>{t('mcpConnect.renewAction')}</Link>
          </div>}
          {requestsExecute && status === 'pending' && <div className="mcp-connect-notice">
            <h2>{t('mcpConnect.pendingTitle')}</h2>
            <p>{t('mcpConnect.pendingBody')}</p>
            <Link className="mcp-connect-primary" href={settingsHref}>{t('mcpConnect.pendingAction')}</Link>
          </div>}
          {requestsExecute && status === 'off' && <div className="mcp-connect-notice">
            <h2>{t('mcpConnect.offTitle')}</h2>
            <p>{t('mcpConnect.offBody')}</p>
            <Link className="mcp-connect-primary" href={settingsHref}>{t('mcpConnect.offAction')}</Link>
          </div>}
          {requestsExecute && status === 'unavailable' && <div className="mcp-connect-notice">
            <h2>{t('mcpConnect.unavailableTitle')}</h2>
            <p>{t('mcpConnect.unavailableBody')}</p>
            <Link className="mcp-connect-primary" href={settingsHref}>{t('mcpConnect.unavailableAction')}</Link>
          </div>}
          {requestsExecute && embeddedWallet && !delegation && !delegationError && <p className="mcp-connect-loading" role="status">{t('mcpConnect.checkingLimits')}</p>}
          <details className="mcp-connect-details">
            <summary>{t('mcpConnect.details')}</summary>
            <dl><dt>{t('mcpConnect.connectionId')}</dt><dd>{details.clientId}</dd><dt>{t('mcpConnect.returnAddress')}</dt><dd>{details.callbackUrl}</dd></dl>
          </details>
        </>}
      {unavailable && <p className="mcp-connect-error" role="alert">{!uid ? t('mcpConnect.startFromApp') : t('mcpConnect.temporarilyUnavailable')}</p>}
      {error && <p className="mcp-connect-error" role="alert">{error}</p>}
      {delegationError && <div className="mcp-connect-notice">
        <p className="mcp-connect-error" role="alert">{delegationError}</p>
        <button className="mt-2 text-sm underline underline-offset-4" type="button" onClick={() => void delegationQuery.refetch()}>{t('connections.tryAgain')}</button>
      </div>}
      {requiresEmbeddedWallet && <div className="mcp-connect-notice" role="status"><p>{t('walletAuth.agentConnection')}</p><Link className="mcp-connect-primary" href={mcpEnrollmentLinks(uid).settings}>{t('nav.settings')}</Link></div>}
      {!auth.configured && <p className="mcp-connect-error" role="alert">{t('mcpConnect.signInUnavailable')}</p>}
      {!auth.authenticated ? (
        <button className="mcp-connect-primary" disabled={unavailable || !details || !auth.configured || !auth.ready} onClick={auth.open} type="button">
          {auth.ready ? t('mcpConnect.signIn') : t('mcpConnect.loadingSignIn')}
          <ChevronRightIcon size={18} />
        </button>
      ) : (
        <button className="mcp-connect-primary" disabled={unavailable || !details || !embeddedWallet || busy || (needsNativeConsent && !allowNativeClient) || (requestsExecute && (!allowExecute || !delegationId))} onClick={() => void authorize()} type="button">
          {busy ? t('mcpConnect.connecting') : auth.address ? (connector ? t('mcpConnect.connectToApp', { app: appName }) : t('mcpConnect.allowConnection')) : t('mcpConnect.gettingReady')}
          {!busy && <ChevronRightIcon size={18} />}
        </button>
      )}
      {details && <button className="mt-3 text-sm text-muted-foreground hover:text-foreground" disabled={busy} onClick={() => void refuse()} type="button">{t('common.cancel')}</button>}
      {!auth.authenticated && <p className="mcp-connect-sign-in-note">{t('walletAuth.optionalEmail')}</p>}
      </section>
      <p className="mcp-connect-footer">
        {t.rich('mcpConnect.footer', { link: (chunks) => <Link href={mcpEnrollmentLinks(uid).settings}>{chunks}</Link> })}
      </p>
    </main>
  );
}
