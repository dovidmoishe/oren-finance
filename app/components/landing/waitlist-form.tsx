"use client";

import { ArrowRight, Check, MailCheck } from "lucide-react";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { cn } from "@/components/ui";
import { ApiError } from "@/services/api-client";
import { confirmWaitlist, joinWaitlist, type WaitlistSource } from "@/services/waitlist-service";

type State =
  | { kind: "idle" } | { kind: "sending" } | { kind: "sent"; email: string } | { kind: "error"; message: string }
  | { kind: "confirm" } | { kind: "confirming" } | { kind: "joined" } | { kind: "invalid" };

function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 429) return "Too many tries. Wait a few minutes and try again.";
  if (error instanceof ApiError && error.status === 400) return error.message;
  return "Something went wrong. Try again in a minute.";
}

function Notice({ icon, title, children, className }: { icon: ReactNode; title: string; children: ReactNode; className?: string }) {
  return <div className={cn("waitlist-done flex items-start gap-[12px] rounded-[20px] bg-white p-[18px]", className)} role="status">
    <span aria-hidden className="grid size-[34px] shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text">{icon}</span>
    <span className="min-w-0 flex-1"><strong className="block text-[15px] font-medium text-valley-ink">{title}</strong>{children}</span>
  </div>;
}

/**
 * Email sign-up for the autonomous trading waitlist. The server counts a sign-up only after
 * the person opens the emailed link and presses Confirm here, so mail scanners that open
 * links cannot confirm anyone.
 */
export function WaitlistForm({ source, confirmToken, className }: { source: WaitlistSource; confirmToken?: string; className?: string }) {
  const id = useId();
  const [state, setState] = useState<State>(confirmToken ? { kind: "confirm" } : { kind: "idle" });
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");

  // Keep the token out of the address bar, history and analytics once the page has it.
  useEffect(() => {
    if (!confirmToken) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("confirm");
    window.history.replaceState(window.history.state, "", url);
  }, [confirmToken]);

  if (state.kind === "joined") return <Notice className={className} icon={<Check size={17} strokeWidth={2.4} />} title="You are on the list.">
    <span className="mt-[2px] block text-[13.5px] leading-[1.55] text-valley-muted">Your email is confirmed. We will write when your invite is ready.</span>
  </Notice>;

  if (state.kind === "confirm" || state.kind === "confirming") return <Notice className={className} icon={<MailCheck size={17} strokeWidth={2} />} title="One more step.">
    <span className="mt-[2px] block text-[13.5px] leading-[1.55] text-valley-muted">Confirm your email to keep your place in line.</span>
    <button className="mt-[12px] inline-flex h-[40px] items-center gap-[7px] rounded-full bg-valley-ink px-[16px] text-[14px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) disabled:opacity-60" disabled={state.kind === "confirming"} onClick={async () => {
      if (!confirmToken) return;
      setState({ kind: "confirming" });
      try {
        await confirmWaitlist(confirmToken);
        setState({ kind: "joined" });
      } catch {
        setState({ kind: "invalid" });
      }
    }} type="button">{state.kind === "confirming" ? "Confirming…" : <>Confirm my spot<ArrowRight aria-hidden size={15} strokeWidth={1.8} /></>}</button>
  </Notice>;

  if (state.kind === "sent") return <Notice className={className} icon={<MailCheck size={17} strokeWidth={2} />} title="Check your inbox.">
    <span className="mt-[2px] block text-[13.5px] leading-[1.55] text-valley-muted">We sent a link to <span className="font-medium text-[#2b2722]">{state.email}</span>. Open it to confirm and keep your place in line.</span>
  </Notice>;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state.kind === "sending") return;
    setState({ kind: "sending" });
    try {
      await joinWaitlist({ email: email.trim(), consent, source, website });
      setState({ kind: "sent", email: email.trim() });
    } catch (error) {
      setState({ kind: "error", message: errorMessage(error) });
    }
  };

  return <form className={cn("w-full", className)} noValidate={false} onSubmit={submit}>
    {state.kind === "invalid" ? <p className="mb-[10px] text-[13px] text-[#8a5a2b]" role="alert">That confirmation link did not work. Join again to get a new one.</p> : null}
    <div className="waitlist-field flex items-center gap-[8px] rounded-full bg-white py-[6px] pl-[18px] pr-[6px] transition-shadow duration-200">
      <label className="sr-only" htmlFor={`${id}-email`}>Email address</label>
      <input autoComplete="email" className="min-w-0 flex-1 bg-transparent text-[15px] text-valley-ink outline-none placeholder:text-[#a49c8f]" id={`${id}-email`} inputMode="email" maxLength={254} name="email" onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required type="email" value={email} />
      <button className="inline-flex h-[42px] shrink-0 items-center gap-[7px] rounded-full bg-valley-ink px-[18px] text-[14px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) disabled:opacity-60" disabled={state.kind === "sending"} type="submit">
        {state.kind === "sending" ? "Joining…" : "Join the waitlist"}{state.kind === "sending" ? null : <ArrowRight aria-hidden size={15} strokeWidth={1.8} />}
      </button>
    </div>
    {/* Left empty by people; bots that fill every field are dropped by the server. The name and
        label are ones browsers and password managers do not autofill. */}
    <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label htmlFor={`${id}-trap`}>Leave this field empty</label>
      <input autoComplete="off" data-1p-ignore data-lpignore="true" id={`${id}-trap`} name="oren-trap" onChange={(event) => setWebsite(event.target.value)} tabIndex={-1} type="text" value={website} />
    </div>
    <label className="mt-[12px] flex cursor-pointer items-start gap-[9px] px-[6px] text-[12.5px] leading-[1.5] text-valley-muted" htmlFor={`${id}-consent`}>
      <input checked={consent} className="mt-[2px] size-[15px] shrink-0 cursor-pointer accent-(--brand)" id={`${id}-consent`} onChange={(event) => setConsent(event.target.checked)} required type="checkbox" />
      <span>Email me about autonomous trading, including my invite and product updates. Unsubscribe anytime.</span>
    </label>
    {state.kind === "error" ? <p className="mt-[10px] px-[6px] text-[13px] text-negative" role="alert">{state.message}</p> : null}
  </form>;
}
