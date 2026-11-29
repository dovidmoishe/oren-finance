"use client";

import { Captcha, type UseLoginWithEmail } from "@privy-io/react-auth";
import { KeyRound, Mail } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useT } from "@/i18n/i18n";
import { signInErrorKey, type SignInErrorKey } from "./sign-in-error";

/**
 * The enclosing dialog owns visibility; Privy owns OTP delivery and verification.
 * The dialog can open while Privy is still starting, so typing works at once and
 * submitting waits for `ready`.
 */
export function EmailLogin({ ready = true, standalone = false, sendCode, loginWithCode }: Pick<UseLoginWithEmail, "sendCode" | "loginWithCode"> & { ready?: boolean; standalone?: boolean }) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SignInErrorKey>();
  const mounted = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function requestCode(event?: FormEvent) {
    event?.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await sendCode({ email: email.trim() });
      if (!mounted.current) return;
      setStep("code");
      setCode("");
    } catch (cause) {
      if (!mounted.current) return;
      setError(signInErrorKey(cause, "send"));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await loginWithCode({ code: code.trim() });
    } catch (cause) {
      if (!mounted.current) return;
      setError(signInErrorKey(cause, "verify"));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const Heading = standalone ? "h1" : "h2";
  const FieldIcon = step === "email" ? Mail : KeyRound;
  // The login page shows the field without a visible label (the input keeps its aria-label),
  // with the icon inside the field and the lavender focus ring.
  const inputClass = standalone
    ? "w-full rounded-xl border border-border-strong bg-white py-3.5 pl-11 pr-4 text-[15px] text-valley-ink outline-none transition-[border-color,box-shadow] placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand-tint"
    : "mt-2 w-full rounded-xl border border-border bg-panel px-4 py-3 text-foreground";
  const field = step === "email" ? (
    <input
      aria-label={t("auth.emailLabel")}
      autoComplete="email"
      autoFocus
      className={inputClass}
      onChange={(event) => setEmail(event.target.value)}
      placeholder={t("auth.emailPlaceholder")}
      required
      type="email"
      value={email}
    />
  ) : (
    <input
      aria-label={t("auth.codeLabel")}
      autoComplete="one-time-code"
      autoFocus
      className={standalone ? `${inputClass} font-money tracking-[0.3em] tabular-nums` : inputClass}
      inputMode="numeric"
      onChange={(event) => setCode(event.target.value)}
      placeholder={t("auth.codePlaceholder")}
      required
      value={code}
    />
  );

  return (
    <form className="space-y-4" onSubmit={step === "email" ? requestCode : verifyCode}>
      <Captcha />
      <div className={standalone ? "mb-8 text-center" : undefined}>
        <Heading className={standalone ? "text-[1.75rem] font-medium leading-tight tracking-[-0.035em] text-valley-ink" : "text-xl font-semibold"}>
          {step === "code" ? t("auth.codeTitle") : standalone ? t("login.title") : t("auth.title")}
        </Heading>
        <p className={standalone ? "mt-2 text-sm text-muted text-pretty" : "mt-1 text-sm text-muted"}>
          {step === "email" ? t("auth.subtitle") : t("auth.codeSent", { email })}
        </p>
      </div>
      {standalone ? (
        <label className="relative block">
          <span className="sr-only">{step === "email" ? t("auth.emailLabel") : t("auth.codeLabel")}</span>
          <FieldIcon aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted" strokeWidth={1.75} />
          {field}
        </label>
      ) : (
        <label className="block text-sm font-medium">
          {step === "email" ? t("auth.emailLabel") : t("auth.codeLabel")}
          {field}
        </label>
      )}
      {error ? <p className="text-sm text-error" role="alert">{t(error)}</p> : null}
      <button className={`w-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50 ${standalone ? "rounded-full py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" : "rounded-xl py-3"}`} disabled={busy || !ready} type="submit">
        {busy || !ready ? t("auth.waiting") : step === "email" ? t("auth.continue") : t("auth.verify")}
      </button>
      {step === "code" ? (
        <div className={standalone ? "flex justify-between text-sm text-muted [&>button:hover]:text-valley-ink" : "flex justify-between text-sm"}>
          <button disabled={busy} onClick={() => { setStep("email"); setError(undefined); }} type="button">{t("auth.changeEmail")}</button>
          <button disabled={busy} onClick={() => void requestCode()} type="button">{t("auth.resend")}</button>
        </div>
      ) : null}
    </form>
  );
}
