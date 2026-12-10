"use client";

import { ArrowLeft, Equal, LoaderCircle, Mail, MessageSquareText, Plus, X as XIcon } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { StockLogo } from "@/components/stock/stock-logo";
import { BasketProposal } from "@/components/trading/basket-proposal";
import { Button, cn, formatCurrency, formatNumber } from "@/components/ui";
import type { CardBasketState } from "@/hooks/use-card-basket";
import { useI18n } from "@/i18n/i18n";
import { BASKET_AMOUNT_PRESETS, MIN_BASKET_LEG_USD, parseBasketAmount, type BasketFailure, type BasketRefusal } from "@/lib/x-card-basket";
import type { MessageKey } from "@/i18n/i18n";

/**
 * The basket sheet: a bottom sheet on phones, a centred dialog on larger screens.
 * It renders the hook's state; every decision lives in `useCardBasket`.
 */
export function CardBasketSheet({ state }: { state: CardBasketState }) {
  const { t } = useI18n();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { closeSheet } = state;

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
      aria-labelledby={titleId}
      className="oren-deposit-modal m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl border border-border bg-panel p-5 text-foreground shadow-2xl sm:p-6 at-most-767:mb-0 at-most-767:max-h-[92dvh] at-most-767:w-full at-most-767:max-w-none at-most-767:rounded-b-none at-most-767:border-b-0 at-most-767:pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      onCancel={closeSheet}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeSheet();
      }}
      ref={dialog}
    >
      <span aria-hidden className="mx-auto -mt-1 mb-3 hidden h-1 w-10 rounded-full bg-border at-most-767:block" />
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-xl font-semibold" id={titleId}>{t("card.basket.title")}</h2>
        <button aria-label={t("card.basket.close")} className="grid size-9 place-items-center rounded-full text-muted hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus" onClick={closeSheet} type="button">
          <XIcon aria-hidden size={16} />
        </button>
      </div>

      {state.basket ? (
        <div className="mt-4 space-y-4">
          <BasketProposal basket={state.basket} onReview={state.review} />
          <Dropped state={state} />
          <button className="inline-flex min-h-10 items-center gap-1.5 text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus" onClick={state.startOver} type="button">
            <ArrowLeft aria-hidden size={15} /> {t("card.basket.change")}
          </button>
        </div>
      ) : (
        <BasketForm state={state} />
      )}

      <p className="mt-4 text-center text-xs text-muted">{t("card.basket.notRecommendation")}</p>
    </dialog>
  );
}

function BasketForm({ state }: { state: CardBasketState }) {
  const { locale, t } = useI18n();
  const problemId = useId();
  const { plan, preview, kept, problem } = state;
  const split = state.splitLabel;
  const typed = parseBasketAmount(state.amount);
  const problemText = () => {
    if (problem === "noStocks") return t("card.basket.keepOne");
    if (problem === "invalidAmount") return state.amountIssue === "ambiguous" ? t("card.basket.amountAmbiguous") : t("card.basket.amountInvalid");
    return t("card.basket.minimum", { amount: formatCurrency(state.minimumUsd, locale), perStock: formatCurrency(MIN_BASKET_LEG_USD, locale, 0) });
  };
  const failureText = (failure: BasketFailure) => {
    if (failure.kind === "preview") return t("card.basket.previewDisabled");
    if (failure.kind === "refused") return t(REFUSAL_KEYS[failure.reason], { perStock: formatCurrency(MIN_BASKET_LEG_USD, locale, 0) });
    // A refusal the app doesn't know yet: the server's own words beat a vague failure.
    if (failure.kind === "server") return failure.message;
    return t("card.basket.failed");
  };
  return (
    <form
      className="mt-1"
      onSubmit={(event) => {
        event.preventDefault();
        state.submit();
      }}
    >
      <p className="flex items-center gap-1.5 text-sm text-muted">
        {split.kind === "equal" ? <Equal aria-hidden size={14} /> : <MessageSquareText aria-hidden size={14} />}
        {split.kind === "equal" ? t("card.basket.splitEvenly") : split.kind === "yours" ? t("card.basket.splitByYourPosts") : t("card.basket.splitByPosts", { username: split.username })}
      </p>

      <fieldset className="mt-4">
        <legend className="text-xs font-semibold text-muted">{t("card.basket.stocks")}</legend>
        <ul className="mt-2 space-y-2">
          {plan.rows.map((row, index) => {
            const shown = preview[index];
            const on = kept.has(row.pick.assetId);
            return (
              <li key={row.pick.assetId}>
                <label className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-3 transition-opacity", !on && "opacity-55")}>
                  <input checked={on} className="mt-2 size-5 shrink-0 accent-foreground" onChange={() => state.toggle(row.pick.assetId)} type="checkbox" />
                  <StockLogo className="mt-0.5 size-8 rounded-full" logoUrl={row.pick.logo} size={32} ticker={row.pick.ticker} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-sm font-medium">{row.pick.ticker} <span className="font-normal text-muted">{row.pick.name}</span></span>
                      <span className="shrink-0 font-mono text-sm tabular-nums">{formatCurrency(shown?.amountUsd, locale)}</span>
                    </span>
                    <span className="mt-0.5 block text-xs tabular-nums text-muted">
                      {on && shown?.weightPercent !== undefined ? t("card.basket.weight", { percent: formatNumber(shown.weightPercent, locale, 0) }) : t("card.basket.leftOut")}
                    </span>
                    {row.reason ? <span className="mt-1 block text-xs leading-5 text-muted">{row.reason}</span> : null}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      <label className="mt-5 block text-xs font-semibold text-muted" htmlFor={`${problemId}-amount`}>{t("card.basket.amount")}</label>
      <input
        aria-describedby={state.problemShown ? problemId : undefined}
        aria-invalid={(state.problemShown && (problem === "invalidAmount" || problem === "belowMinimum")) || undefined}
        autoComplete="off"
        className="mt-1 h-12 w-full rounded-[14px] border border-border bg-background px-3 font-mono text-base text-foreground outline-none focus:border-border-strong"
        id={`${problemId}-amount`}
        inputMode="decimal"
        onBlur={state.checkAmount}
        onChange={(event) => state.setAmount(event.target.value)}
        type="text"
        value={state.amount}
      />
      <div aria-label={t("card.basket.presets")} className="mt-2 flex gap-2" role="group">
        {BASKET_AMOUNT_PRESETS.map((preset) => (
          <button
            aria-pressed={typed === preset}
            className="min-h-10 flex-1 rounded-full border border-border text-sm font-medium tabular-nums hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            key={preset}
            onClick={() => state.setAmount(String(preset))}
            type="button"
          >
            {formatCurrency(preset, locale, 0)}
          </button>
        ))}
      </div>

      {/* Polite, and always present, so a screen reader hears the change without an alarm per keystroke. */}
      <p aria-live="polite" className="mt-3 text-sm text-error empty:hidden" id={problemId}>
        {state.problemShown ? problemText() : null}
      </p>
      {state.problemShown ? null : <p className="mt-3 text-xs leading-5 text-muted">{t("card.basket.previewNote")}</p>}

      {state.failure ? (
        <p className="mt-3 rounded-[12px] bg-error-surface p-3 text-sm text-error" role="alert">
          {failureText(state.failure)}
        </p>
      ) : null}

      <Action state={state} />
    </form>
  );
}

const REFUSAL_KEYS: Record<BasketRefusal, MessageKey> = {
  tooSmall: "card.basket.errors.tooSmall",
  notOnCard: "card.basket.errors.notOnCard",
  noneTradable: "card.basket.errors.noneTradable",
  keepOne: "card.basket.keepOne",
  signIn: "card.basket.errors.signIn",
  rateLimited: "card.basket.errors.rateLimited",
  cardGone: "card.basket.errors.cardGone",
};

function Action({ state }: { state: CardBasketState }) {
  const { t } = useI18n();
  const wide = "mt-4 w-full";
  switch (state.account) {
    case "previewDisabled":
      return (
        <>
          <Button className={wide} disabled shape="pill" size="xl" variant="primary">{t("card.basket.continue")}</Button>
          <p className="mt-2 text-center text-xs text-muted" role="status">{t("card.basket.previewDisabled")}</p>
        </>
      );
    case "signedOut":
      return <Button className={wide} onClick={state.signIn} shape="pill" size="xl" type="button" variant="primary">{t("card.basket.signIn")}</Button>;
    case "emailNeeded":
      return (
        <>
          <p className="mt-4 text-sm text-muted" role="status">{t("card.basket.emailNeeded")}</p>
          <Button className="mt-2 w-full" onClick={state.addEmail} shape="pill" size="xl" type="button" variant="primary">
            <Mail aria-hidden className="size-4" /> {t("card.basket.addEmail")}
          </Button>
        </>
      );
    case "walletPreparing":
      return (
        <Button aria-busy className={wide} disabled shape="pill" size="xl" variant="primary">
          <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> {t("card.basket.walletPreparing")}
        </Button>
      );
    case "walletFailed":
      return (
        <>
          <p className="mt-4 text-sm text-error" role="alert">{t("card.basket.walletFailed")}</p>
          <Button className="mt-2 w-full" onClick={state.retryWallet} shape="pill" size="xl" type="button" variant="primary">{t("card.basket.retryWallet")}</Button>
        </>
      );
    default:
      return (
        <>
          <Button aria-busy={state.building || undefined} className={wide} disabled={state.problemShown || state.building} shape="pill" size="xl" type="submit" variant="primary">
            {state.building ? <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : null}
            {state.building ? t("card.basket.building") : t("card.basket.continue")}
          </Button>
          <AddMoney state={state} />
        </>
      );
  }
}

/** Visitors from X often have an empty wallet; buying needs USDC in it, which only shows when signing otherwise. */
export function AddMoney({ state }: { state: Pick<CardBasketState, "addMoney"> }) {
  const { t } = useI18n();
  return (
    <p className="mt-3 flex flex-wrap items-center justify-center gap-x-2 text-center text-xs leading-5 text-muted">
      {t("card.basket.addMoneyNote")}
      <button className="inline-flex min-h-10 items-center gap-1 font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus" onClick={state.addMoney} type="button">
        <Plus aria-hidden size={14} /> {t("card.basket.addMoney")}
      </button>
    </p>
  );
}

/** Kept stocks the server couldn't put in the basket. */
export function Dropped({ state }: { state: Pick<CardBasketState, "dropped"> }) {
  const { t } = useI18n();
  if (state.dropped.length === 0) return null;
  return <p className="rounded-[12px] bg-panel-subtle p-3 text-xs leading-5 text-muted" role="status">{t("card.basket.dropped", { tickers: state.dropped.map((pick) => pick.ticker).join(", ") })}</p>;
}
