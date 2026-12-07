"use client";

import { Wallet } from "lucide-react";
import type { RefObject } from "react";
import { useT } from "@/i18n/i18n";
import { EmailLogin } from "../email-login";

type EmailLoginProps = React.ComponentProps<typeof EmailLogin>;

type SignInViewProps = {
  ready: boolean;
  sendCode: EmailLoginProps["sendCode"];
  loginWithCode: EmailLoginProps["loginWithCode"];
  signInWithWallet: () => void;
};

/** The /login page's own sign-in: email first, then a wallet. */
export function StandaloneSignIn({ ready, sendCode, loginWithCode, signInWithWallet }: SignInViewProps) {
  const t = useT();
  return (
    <>
      <EmailLogin standalone ready={ready} sendCode={sendCode} loginWithCode={loginWithCode} />
      <p className="my-5 flex items-center gap-3 text-xs text-muted before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        {t("walletAuth.or")}
      </p>
      <button
        type="button"
        disabled={!ready}
        onClick={signInWithWallet}
        className="flex w-full items-center justify-center gap-2 rounded-full border border-border-strong bg-white px-4 py-3.5 text-sm font-medium text-valley-ink transition-colors hover:bg-valley-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
      >
        <Wallet aria-hidden className="size-4" strokeWidth={1.5} />
        {t("walletAuth.continueWallet")}
      </button>
    </>
  );
}

/** The sign-in dialog the rest of the app opens. */
export function SignInDialog({
  dialogRef, visible, onClose, ready, sendCode, loginWithCode, signInWithWallet,
}: SignInViewProps & { dialogRef: RefObject<HTMLDialogElement | null>; visible: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <dialog
      ref={dialogRef}
      aria-label={t("auth.title")}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-panel p-6 text-foreground shadow-xl backdrop:bg-scrim/30"
      onCancel={onClose}
      onClose={onClose}
    >
      <button
        aria-label={t("auth.closeLabel")}
        className="mb-4 ml-auto block text-sm text-muted"
        onClick={onClose}
        type="button"
      >
        {t("auth.close")}
      </button>
      {visible && <EmailLogin ready={ready} sendCode={sendCode} loginWithCode={loginWithCode} />}
      {visible && <><div className="my-4 flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-border" />{t('walletAuth.or')}<span className="h-px flex-1 bg-border" /></div><button type="button" disabled={!ready} className="w-full rounded-xl border border-border px-4 py-3 text-sm font-semibold hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50" onClick={() => { dialogRef.current?.close(); onClose(); signInWithWallet(); }}>{t('walletAuth.continueWallet')}</button><p className="mt-3 text-center text-xs leading-5 text-muted">{t('walletAuth.optionalEmail')}</p></>}
    </dialog>
  );
}
