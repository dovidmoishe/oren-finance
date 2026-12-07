"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Lock as LockIcon, LockOpen as LockOpenIcon, X as XIcon } from "lucide-react";

import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, cn, formatCurrency } from "@/components/ui";
import { IconChip, dashboardCard } from "@/components/ui/dashboard-card";
import { useFunding } from "@/hooks/use-funding";
import { usePortfolioRefresh } from "@/hooks/use-portfolio-refresh";
import { MessageKeyError, shownFromUnknown, shownKey, useI18n, useShownMessage, useT, type ShownMessage } from "@/i18n/i18n";
import { ApiError } from "@/services/api-client";
import { approveServerTrade, forgetApproval, getServerApproval, type TradeApproval } from "@/services/approval-service";
import { financialExecutionEnabled } from "@/services/environment";
import {
  PRIVATE_ADD_KIND,
  atomicToUsdc,
  preparePrivateAdd,
  recoverPrivateAdd,
  usdcToAtomic,
} from "@/services/private-balance/private-add-service";
import { walletSessionIsCurrent } from "@/services/wallet-session";
import { solCost } from "@/services/withdrawal-service";
import { PrivateVaultError, usePrivateBalanceStore, type UnlockStep } from "@/store/private-balance-store";
import { useWalletStore } from "@/store/wallet-store";

type Mode = "add" | "cashOut";
type AddFlow = { stage: "loading" | "edit" | "review" | "pending" | "confirmed" | "failed"; approval?: TradeApproval };

const unlockSteps = {
  signing: "privateBalance.stepSigning",
  opening: "privateBalance.stepOpening",
  registering: "privateBalance.stepRegistering",
  reading: "privateBalance.stepReading",
} as const satisfies Record<UnlockStep, string>;

// Read in event handlers only; kept outside the components for the purity lint.
const currentTime = () => Date.now();
const masked = "••••";
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const inputClass = "w-full rounded-xl border border-border bg-background px-3 py-3 text-sm outline-offset-2";

/**
 * The private balance tile on the portfolio: locked until the wallet signs, then an amount
 * with Add and Cash out. Shows `fallback` instead when the private balance is off for this account.
 */
export function PrivateBalanceCard({ hidden, fallback, className }: { hidden: boolean; fallback?: ReactNode; className?: string }) {
  const auth = useOrenAuth();
  const { locale, t } = useI18n();
  const wallet = useWalletStore((state) => state.address);
  const phase = usePrivateBalanceStore((state) => state.phase);
  const storeWallet = usePrivateBalanceStore((state) => state.wallet);
  const usdc = usePrivateBalanceStore((state) => state.usdc);
  const error = usePrivateBalanceStore((state) => state.error);
  const errorDetail = usePrivateBalanceStore((state) => state.errorDetail);
  const load = usePrivateBalanceStore((state) => state.load);
  const unlock = usePrivateBalanceStore((state) => state.unlock);
  const prewarm = usePrivateBalanceStore((state) => state.prewarm);
  const step = usePrivateBalanceStore((state) => state.step);
  const lock = usePrivateBalanceStore((state) => state.lock);
  const [mode, setMode] = useState<Mode>();
  const { authenticated, getAccessToken, signPrivateAccountMessage } = auth;

  useEffect(() => {
    if (financialExecutionEnabled && authenticated && wallet) void load(wallet, getAccessToken);
  }, [authenticated, wallet, load, getAccessToken]);

  if (!financialExecutionEnabled || !authenticated || !wallet || storeWallet !== wallet) return fallback ?? null;
  if (phase === "unknown" || phase === "unavailable") return fallback ?? null;

  const open = phase === "open";
  const label = t("privateBalance.title");
  return (
    <section aria-label={label} className={cn(dashboardCard, "flex min-h-44 min-w-0 flex-col p-5", className)} title={t(open ? "privateBalance.note" : "privateBalance.unlockHint")}>
      <div className="flex items-start justify-between gap-3">
        <IconChip icon={open ? LockOpenIcon : LockIcon} />
        {open ? (
          <button
            aria-label={t("privateBalance.lock")}
            className="grid size-10 shrink-0 place-items-center rounded-full border border-border text-foreground transition-[background-color,transform] duration-150 hover:bg-panel-subtle active:scale-95 focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:size-11"
            onClick={lock}
            title={t("privateBalance.lock")}
            type="button"
          >
            <LockIcon aria-hidden="true" size={16} strokeWidth={1.5} />
          </button>
        ) : (
          <Button
            disabled={phase === "opening"}
            onClick={() => void unlock({ wallet, getToken: getAccessToken, sign: signPrivateAccountMessage })}
            // Intent to unlock: start loading the worker now. It holds no key until the signature.
            onFocus={() => prewarm(getAccessToken)}
            onPointerEnter={() => prewarm(getAccessToken)}
            onTouchStart={() => prewarm(getAccessToken)}
            size="sm"
            variant="primary"
          >
            {t(phase === "opening" ? "privateBalance.unlocking" : "privateBalance.unlock")}
          </Button>
        )}
      </div>
      <p aria-live="polite" className="mt-3 truncate text-xs leading-5 text-muted empty:hidden" role="status">
        {phase === "opening" && step ? t(unlockSteps[step]) : null}
      </p>
      {/* The step line takes 16px of the amount's top padding, so the tile's height stays the same. */}
      <p className={cn("mt-auto break-words text-[1.75rem] leading-none font-medium tracking-[-0.035em] font-money tabular-nums", phase === "opening" && step ? "pt-2" : "pt-6")}>
        {open && !hidden && usdc !== undefined ? formatCurrency(Number(atomicToUsdc(usdc)), locale) : masked}
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="font-normal! text-sm text-muted">{label}</h2>
        {open ? (
          <div className="flex gap-1.5">
            <Button onClick={() => setMode("add")} size="sm" variant="secondary">{t("privateBalance.add")}</Button>
            <Button onClick={() => setMode("cashOut")} size="sm" variant="secondary">{t("privateBalance.cashOut")}</Button>
          </div>
        ) : null}
      </div>
      {error ? (
        <p className="mt-3 text-xs leading-5 text-error" role="alert">
          {t(error === "mismatch" ? "privateBalance.errorMismatch" : "privateBalance.errorFailed")}
          {error === "failed" && errorDetail ? <span className="mt-1 block text-muted">{errorDetail}</span> : null}
        </p>
      ) : null}
      {mode && open ? <PrivateBalanceDialog key={mode} mode={mode} onClose={() => setMode(undefined)} wallet={wallet} /> : null}
    </section>
  );
}

function PrivateBalanceDialog({ mode, wallet, onClose }: { mode: Mode; wallet: string; onClose: () => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="private-balance-title"
      className="oren-deposit-modal m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl border border-border bg-panel p-5 text-foreground shadow-2xl sm:p-6"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}
    >
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-xl font-semibold" id="private-balance-title">
          {t(mode === "add" ? "privateBalance.addTitle" : "privateBalance.cashOutTitle")}
        </h2>
        <button aria-label={t("common.close")} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-background focus-visible:outline-2 focus-visible:outline-focus" onClick={onClose} type="button">
          <XIcon aria-hidden="true" size={16} />
        </button>
      </div>
      <p className="mt-2 text-sm leading-6 text-muted">{t(mode === "add" ? "privateBalance.addIntro" : "privateBalance.cashOutIntro")}</p>
      {mode === "add" ? <AddForm onClose={onClose} wallet={wallet} /> : <CashOutForm onClose={onClose} wallet={wallet} />}
    </dialog>
  );
}

function Summary({ label, amount, from, to, fee }: { label: string; amount: string; from: string; to: string; fee: string }) {
  const t = useT();
  return (
    <div className="rounded-2xl border border-border bg-background p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold font-money tabular-nums">{amount} USDC</p>
      <dl className="mt-4 space-y-3 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-muted">{t("transfer.from")}</dt><dd className="text-right">{from}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted">{t("transfer.to")}</dt><dd className="text-right">{to}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted">{t("transfer.network")}</dt><dd>Solana</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted">{t("transfer.networkFee")}</dt><dd>{fee}</dd></div>
      </dl>
    </div>
  );
}

function Receipt({ signature }: { signature?: string }) {
  const t = useT();
  if (!signature) return null;
  return (
    <a className="block text-sm underline" href={`https://solscan.io/tx/${encodeURIComponent(signature)}`} rel="noopener noreferrer" target="_blank">
      {t("privateBalance.viewTx")}
    </a>
  );
}

/** Adds money through the shared approval path: the server builds the transfer, the wallet authorizes that exact one. */
function AddForm({ wallet, onClose }: { wallet: string; onClose: () => void }) {
  const { getAccessToken, authorizeTrade } = useOrenAuth();
  const t = useT();
  const { snapshot } = useFunding(wallet, getAccessToken);
  const refreshPortfolio = usePortfolioRefresh();
  const privateAddress = usePrivateBalanceStore((state) => state.privateAddress);
  const refreshPrivate = usePrivateBalanceStore((state) => state.refresh);
  const [amount, setAmount] = useState("");
  const [flow, setFlow] = useState<AddFlow>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownMessage>();
  const [now, setNow] = useState(currentTime);
  const lock = useRef(false);
  const mounted = useRef(true);
  const requestId = useRef<string | undefined>(undefined);
  const errorText = useShownMessage(error);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // An earlier add whose answer was lost must be resolved before another is prepared.
  // Until the user acts, the form follows that check; a failed check opens the form.
  const recovery = useQuery({
    queryKey: ["wallet", wallet, "private-add-recovery"],
    queryFn: async () => (await recoverPrivateAdd(wallet, await getAccessToken())) ?? null,
    staleTime: 0,
    gcTime: 0,
  });
  const recovered: AddFlow = recovery.isPending ? { stage: "loading" }
    : recovery.data ? { stage: "pending", approval: recovery.data }
    : { stage: "edit" };
  const { stage, approval } = flow ?? recovered;

  useEffect(() => {
    if (stage !== "review") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const acceptStatus = useCallback((result: TradeApproval) => {
    if (result.kind !== PRIVATE_ADD_KIND || result.wallet !== wallet) throw new MessageKeyError("privateBalance.mismatch");
    if (result.status === "confirmed" || result.status === "failed") {
      forgetApproval(result.id);
      setFlow({ stage: result.status, approval: result });
      if (result.status === "confirmed") {
        void refreshPrivate();
        void refreshPortfolio().catch(() => { /* The add stands even if the portfolio cannot refresh. */ });
      }
    } else setFlow({ stage: "pending", approval: result });
  }, [refreshPortfolio, refreshPrivate, wallet]);

  // Poll only the existing approval. A lost response must never create a second add.
  // The poll keeps the same id and stage, so its own updates never restart the budget.
  const pendingId = stage === "pending" ? approval?.id : undefined;
  useEffect(() => {
    if (!pendingId) return;
    let stopped = false;
    const current = walletSessionIsCurrent();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function poll(id: string) {
      try {
        const token = await getAccessToken();
        if (stopped || !current()) return;
        const result = await getServerApproval(id, token);
        if (stopped || !current()) return;
        if (result.status === "confirmed" || result.status === "failed") {
          acceptStatus(result);
          return;
        }
        setFlow({ stage: "pending", approval: result });
      } catch { /* Keep waiting when the status cannot be read. */ }
      if (!stopped && current() && ++attempts < 30) timer = setTimeout(() => void poll(id), 2000);
    }
    timer = setTimeout(() => void poll(pendingId), 2000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pendingId, getAccessToken, acceptStatus]);

  async function prepare(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const atomic = usdcToAtomic(amount);
    if (atomic === undefined) {
      setError(shownKey("privateBalance.amountInvalid"));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(undefined);
    const currentSession = walletSessionIsCurrent();
    const current = () => mounted.current && currentSession();
    try {
      requestId.current ??= crypto.randomUUID();
      const token = await getAccessToken();
      if (!current()) return;
      const result = await preparePrivateAdd({ wallet, amount: amount.trim(), requestId: requestId.current }, token);
      if (!current()) return;
      // The review must describe this request and pay the account this device opened.
      if (
        result.wallet !== wallet ||
        result.kind !== PRIVATE_ADD_KIND ||
        result.details.amountAtomic !== atomic.toString() ||
        result.details.privateAddress !== privateAddress
      )
        throw new MessageKeyError("privateBalance.mismatch");
      setNow(currentTime());
      if (result.status === "prepared") setFlow({ stage: "review", approval: result });
      else acceptStatus(result);
    } catch (cause) {
      if (current()) setError(shownFromUnknown(cause, "privateBalance.prepareFailed"));
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  }

  async function submit(checkOnly = false) {
    if (!approval || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    const currentSession = walletSessionIsCurrent();
    const current = () => mounted.current && currentSession();
    let submissionStarted = false;
    try {
      const token = await getAccessToken();
      if (!current()) return;
      if (checkOnly) {
        let result = await getServerApproval(approval.id, token);
        if (!current()) return;
        // Signed but not yet broadcast: send the same signed bytes again.
        if (result.status === "signed") {
          submissionStarted = true;
          result = await approveServerTrade(approval.id, token, wallet);
        }
        if (current()) acceptStatus(result);
        return;
      }
      if (Date.parse(approval.expiresAt) <= Date.now()) throw new MessageKeyError("privateBalance.expired");
      const signature = await authorizeTrade(approval.id, token);
      if (!current()) return;
      submissionStarted = true;
      const result = await approveServerTrade(approval.id, token, wallet, signature);
      if (current()) acceptStatus(result);
    } catch (cause) {
      if (!current()) return;
      const rejected =
        !submissionStarted ||
        (cause instanceof ApiError &&
          ([400, 401, 403, 404].includes(cause.status) || (cause.details as { code?: string })?.code === "PRIVY_SIGNING_FAILED"));
      if (submissionStarted && !rejected) {
        setFlow({ stage: "pending", approval });
        setError(shownKey("privateBalance.uncertain"));
      } else {
        if (submissionStarted) forgetApproval(approval.id);
        setError(shownFromUnknown(cause, "privateBalance.prepareFailed"));
      }
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  }

  const expired = approval ? Date.parse(approval.expiresAt) <= now : false;
  return (
    <div className="mt-6">
      {stage === "loading" ? (
        <p className="text-sm text-muted" role="status">{t("transfer.checking")}</p>
      ) : stage === "edit" ? (
        <form className="space-y-4" onSubmit={(event) => void prepare(event)}>
          <label className="block text-sm font-medium" htmlFor="private-add-amount">{t("privateBalance.amountLabel")}</label>
          <input
            autoComplete="off"
            className={inputClass}
            disabled={busy}
            id="private-add-amount"
            inputMode="decimal"
            onChange={(event) => {
              requestId.current = undefined;
              setError(undefined);
              setAmount(event.target.value);
            }}
            placeholder="0.00"
            required
            value={amount}
          />
          {snapshot ? <p className="text-xs text-muted" role="status">{t("privateBalance.available", { amount: snapshot.usdc })}</p> : null}
          <Button className="w-full" disabled={busy} type="submit" variant="primary">{t(busy ? "privateBalance.preparing" : "privateBalance.review")}</Button>
        </form>
      ) : approval ? (
        <div className="space-y-5">
          <Summary
            amount={approval.details.amount ?? ""}
            fee={approval.details.gasSponsorship ? t("privateBalance.feeSponsored") : `${solCost(approval.feeLamports)} SOL`}
            from={`${t("privateBalance.orenCash")} · ${short(wallet)}`}
            label={t("privateBalance.youAdd")}
            to={`${t("privateBalance.title")}${approval.details.privateAddress ? ` · ${short(approval.details.privateAddress)}` : ""}`}
          />
          {stage === "review" ? (
            <>
              {expired ? <p className="text-sm text-muted" role="status">{t("privateBalance.expired")}</p> : null}
              <Button className="w-full" disabled={busy || expired} onClick={() => void submit()} variant="primary">{t(busy ? "privateBalance.confirming" : "privateBalance.confirm")}</Button>
              <Button className="w-full" disabled={busy} onClick={() => { requestId.current = undefined; setError(undefined); setFlow({ stage: "edit" }); }}>{t("privateBalance.back")}</Button>
            </>
          ) : (
            <>
              <p className="text-sm leading-6" role="status">
                {t(stage === "confirmed" ? "privateBalance.addConfirmed" : stage === "failed" ? "privateBalance.failed" : "privateBalance.pending")}
              </p>
              <Receipt signature={approval.signature} />
              {stage === "pending" ? (
                <Button className="w-full" disabled={busy} onClick={() => void submit(true)}>{t(busy ? "transfer.checking" : "privateBalance.checkStatus")}</Button>
              ) : (
                <Button className="w-full" onClick={onClose} variant="primary">{t("privateBalance.done")}</Button>
              )}
            </>
          )}
        </div>
      ) : null}
      {errorText ? <p className="mt-4 text-sm leading-6 text-error" role="alert">{errorText}</p> : null}
    </div>
  );
}

/** Cashes out to the user's own wallet. The private balance worker signs; no destination can be chosen here. */
function CashOutForm({ wallet, onClose }: { wallet: string; onClose: () => void }) {
  const t = useT();
  const refreshPortfolio = usePortfolioRefresh();
  const available = usePrivateBalanceStore((state) => state.usdc) ?? "0";
  const cashOut = usePrivateBalanceStore((state) => state.cashOut);
  const cashOutStatus = usePrivateBalanceStore((state) => state.cashOutStatus);
  const refreshPrivate = usePrivateBalanceStore((state) => state.refresh);
  const [amount, setAmount] = useState("");
  const [stage, setStage] = useState<"edit" | "review" | "sending" | "confirmed" | "pending" | "failed">("edit");
  const [signature, setSignature] = useState<string>();
  const [blockhash, setBlockhash] = useState<string>();
  const [checking, setChecking] = useState(false);
  /** Set once a check found no transaction to read, so the refreshed balance is shown instead. */
  const [showBalance, setShowBalance] = useState(false);
  const [error, setError] = useState<ShownMessage>();
  const lock = useRef(false);
  const mounted = useRef(true);
  const errorText = useShownMessage(error);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function review(event: React.FormEvent) {
    event.preventDefault();
    const atomic = usdcToAtomic(amount);
    if (atomic === undefined) setError(shownKey("privateBalance.amountInvalid"));
    else if (atomic > BigInt(available)) setError(shownKey("privateBalance.amountTooHigh"));
    else {
      setError(undefined);
      setStage("review");
    }
  }

  async function send() {
    const atomic = usdcToAtomic(amount);
    if (atomic === undefined || lock.current) return;
    lock.current = true;
    setStage("sending");
    setError(undefined);
    try {
      const sent = await cashOut(atomic.toString());
      if (!mounted.current) return;
      setSignature(sent.signature);
      setBlockhash(sent.blockhash);
      setStage(sent.state === "landed" ? "confirmed" : "pending");
      void refreshPortfolio().catch(() => { /* The cash out stands even if the portfolio cannot refresh. */ });
    } catch (cause) {
      if (!mounted.current) return;
      // Only a relay refusal can mean "may have been sent". Everything else moved nothing.
      if (cause instanceof PrivateVaultError && cause.maybeSent) {
        setStage("pending");
        setError(shownKey("privateBalance.uncertain"));
      } else {
        setStage("failed");
        setError(shownFromUnknown(cause, "privateBalance.failed"));
      }
    } finally {
      lock.current = false;
    }
  }

  // With a signature, read the transaction itself. Without one (the relay may or may
  // not have sent it), the balance is the only answer, so refresh it and show it.
  async function checkStatus() {
    if (lock.current) return;
    lock.current = true;
    setChecking(true);
    try {
      if (!signature) {
        await refreshPrivate();
        if (mounted.current) setShowBalance(true);
        return;
      }
      const state = await cashOutStatus(signature, blockhash);
      if (!mounted.current) return;
      if (state === "landed") {
        setError(undefined);
        setStage("confirmed");
        void refreshPortfolio().catch(() => { /* The cash out stands even if the portfolio cannot refresh. */ });
      } else if (state === "failed" || state === "dropped") {
        setStage("failed");
        setError(shownKey("privateBalance.failed"));
      }
    } catch {
      // Stay pending; the user can check again.
    } finally {
      lock.current = false;
      if (mounted.current) setChecking(false);
    }
  }

  const shownAmount = usdcToAtomic(amount) === undefined ? amount : atomicToUsdc(usdcToAtomic(amount)!);
  return (
    <div className="mt-6">
      {stage === "edit" ? (
        <form className="space-y-4" onSubmit={review}>
          <label className="block text-sm font-medium" htmlFor="private-cash-out-amount">{t("privateBalance.amountLabel")}</label>
          <input
            autoComplete="off"
            className={inputClass}
            id="private-cash-out-amount"
            inputMode="decimal"
            onChange={(event) => {
              setError(undefined);
              setAmount(event.target.value);
            }}
            placeholder="0.00"
            required
            value={amount}
          />
          <p className="text-xs text-muted" role="status">{t("privateBalance.available", { amount: atomicToUsdc(available) })}</p>
          <Button className="w-full" type="submit" variant="primary">{t("privateBalance.review")}</Button>
        </form>
      ) : (
        <div className="space-y-5">
          <Summary
            amount={shownAmount}
            fee={t("privateBalance.feeRelay")}
            from={t("privateBalance.title")}
            label={t("privateBalance.youCashOut")}
            to={`${t("privateBalance.orenCash")} · ${short(wallet)}`}
          />
          {stage === "review" || stage === "sending" ? (
            <>
              <Button className="w-full" disabled={stage === "sending"} onClick={() => void send()} variant="primary">{t(stage === "sending" ? "privateBalance.confirming" : "privateBalance.confirm")}</Button>
              <Button className="w-full" disabled={stage === "sending"} onClick={() => setStage("edit")}>{t("privateBalance.back")}</Button>
            </>
          ) : (
            <>
              {stage === "confirmed" ? <p className="text-sm leading-6" role="status">{t("privateBalance.cashOutConfirmed")}</p> : null}
              {stage === "pending" && !errorText ? <p className="text-sm leading-6" role="status">{t("privateBalance.pending")}</p> : null}
              {stage === "pending" && showBalance ? (
                <p className="text-sm leading-6 text-muted" role="status">{t("privateBalance.available", { amount: atomicToUsdc(available) })}</p>
              ) : null}
              <Receipt signature={signature} />
              {stage === "pending" ? (
                <Button className="w-full" disabled={checking} onClick={() => void checkStatus()}>{t(checking ? "transfer.checking" : "privateBalance.checkStatus")}</Button>
              ) : null}
              <Button className="w-full" onClick={onClose} variant={stage === "confirmed" ? "primary" : "secondary"}>{t("privateBalance.done")}</Button>
            </>
          )}
        </div>
      )}
      {errorText ? <p className="mt-4 text-sm leading-6 text-error" role="alert">{errorText}</p> : null}
    </div>
  );
}
