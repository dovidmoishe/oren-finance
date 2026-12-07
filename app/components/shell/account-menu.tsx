"use client";
import {
  ArrowDownLeft as ArrowDownLeftIcon,
  ArrowUpRight as ArrowUpRightIcon,
  Headset as HeadsetIcon,
  LogOut as LogOutIcon,
  Settings as SettingsIcon,
  Wallet as WalletIcon,
} from "lucide-react";

import { useId, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useOrenAuth } from "@/components/auth/auth-context";
import { RestoreActions, restoreBlocked } from "@/components/auth/restore-actions";
import { Button } from "@/components/ui";
import { useT } from "@/i18n/i18n";
import { useAnchoredPopover } from "@/hooks/use-anchored-popover";

const WithdrawalModal = dynamic(() => import('@/components/portfolio/withdrawal-modal').then(mod => mod.WithdrawalModal), { ssr: false });
const FeedbackModal = dynamic(() => import('@/components/feedback/feedback-modal').then(mod => mod.FeedbackModal), { ssr: false });

export function AccountMenu() {
  const auth = useOrenAuth();
  const t = useT();
  const id = useId();
  const { trigger, menu, onBeforeToggle, onToggle } = useAnchoredPopover();
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  if (!auth.configured) return <span className="sr-only text-xs text-muted sm:not-sr-only">{t("account.signInUnavailable")}</span>;
  if (restoreBlocked(auth)) return <RestoreActions signInLabel={t("account.signIn")} size="sm" />;
  if (!auth.ready) return <span className="sr-only text-xs text-muted sm:not-sr-only" role="status">{t("account.loading")}</span>;
  if (!auth.authenticated) return <Button onClick={auth.open} onFocus={auth.prefetch} onPointerEnter={auth.prefetch} onTouchStart={auth.prefetch} size="sm" variant="primary">{t("account.signIn")}</Button>;
  const initial = (auth.email?.[0] || "U").toUpperCase();
  const close = () => menu.current?.hidePopover();
  return <>
    <button aria-label={t("account.openMenu")} className="grid h-[var(--app-control-icon,2.75rem)] w-[var(--app-control-icon,2.75rem)] place-items-center rounded-full bg-avatar text-base font-semibold text-avatar-foreground outline-offset-4 focus-visible:outline-2" popoverTarget={id} ref={trigger} type="button">
      {initial}
    </button>
    <div className="oren-account-menu" id={id} onBeforeToggle={onBeforeToggle} onToggle={onToggle} popover="auto" ref={menu}>
      <div className="oren-account-menu-surface w-[min(320px,calc(100vw-2rem))] overflow-hidden rounded-3xl border border-border bg-panel p-0 text-foreground shadow-xl">
      <div className="flex items-center gap-3 border-b border-border p-4">
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-avatar font-semibold text-avatar-foreground">{initial}</span>
        <div className="min-w-0"><p className="font-semibold">{t("account.yourAccount")}</p><p className="mt-1 truncate text-sm text-muted">{auth.email || t("account.signedIn")}</p></div>
      </div>
      <div className="grid grid-cols-2 gap-2 p-3">
        <button className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-background px-3 py-4 text-sm font-medium hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus" onClick={() => { close(); auth.openDeposit(); }} type="button"><ArrowDownLeftIcon size={20} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" /> {t("cashFlow.addMoney")}</button>
        <button className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-background px-3 py-4 text-sm font-medium hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus" type="button" onClick={() => { close(); setWithdrawOpen(true); }}><ArrowUpRightIcon size={20} strokeWidth={1.5} aria-hidden="true" /> {t("cashFlow.sendMoney")}</button>
      </div>
      <div aria-label={t("account.actions")} className="p-2">
        {auth.walletKind === 'external' && !auth.walletConnected && <button className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium hover:bg-background focus-visible:outline-2" type="button" onClick={() => { close(); auth.connectWallet(); }}><WalletIcon size={20} strokeWidth={1.5} aria-hidden="true" />{t('walletAuth.reconnect')}</button>}
        <Link className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium hover:bg-background focus-visible:outline-2" href="/app/settings" onClick={close}><SettingsIcon size={20} strokeWidth={1.5} aria-hidden="true" /> {t("nav.settings")}</Link>
        <button className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium hover:bg-background focus-visible:outline-2" onClick={() => { close(); setFeedbackOpen(true); }} type="button"><HeadsetIcon size={20} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" /> {t("account.helpFeedback")}</button>
      </div>
      <div className="border-t border-border p-2">
        <button className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium text-error hover:bg-error-surface" onClick={() => { close(); setWithdrawOpen(false); void auth.signOut(); }} type="button"><LogOutIcon size={20} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" /> {t("account.signOut")}</button>
      </div>
      {auth.error && <p className="px-5 pb-4 text-xs text-error" role="alert">{auth.error}</p>}
      </div>
    </div>
    {withdrawOpen && <WithdrawalModal key={auth.address} onClose={() => setWithdrawOpen(false)} />}
    {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
  </>;
}
