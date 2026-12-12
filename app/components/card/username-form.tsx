"use client";

import { AtSign } from "lucide-react";
import { useId, type FormEvent } from "react";
import { useT } from "@/i18n/i18n";
import { CardButton } from "./card-button";

/**
 * The X username field and its button ("Make the card" unless `submitLabel` says otherwise).
 * The `@` is shown, so people type the bare handle.
 */
export function UsernameForm({ draft, invalid, noticeId, onChange, onSubmit, submitLabel, busy = false }: {
  draft: string;
  invalid: boolean;
  /** The notice under the form, read with the field. */
  noticeId?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  submitLabel?: string;
  busy?: boolean;
}) {
  const t = useT();
  const id = useId();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form className="w-full max-w-[460px] text-left" noValidate onSubmit={submit}>
      <label className="mb-[8px] block pl-[4px] text-[13px] font-medium text-[#474139]" htmlFor={id}>{t("card.form.label")}</label>
      <div className="flex w-full gap-[10px] at-most-767:flex-col">
        {/* `basis-auto` on phones: in a column, `flex-1` alone would squash the field below its height. */}
        <div className="flex h-[52px] min-w-0 flex-1 items-center rounded-full bg-white pl-[18px] pr-[8px] shadow-[0_0_0_1px_rgb(40_30_60/.1),0_1px_2px_rgb(23_23_23/.05),0_10px_24px_-14px_rgb(40_30_60/.35)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--focus),0_10px_24px_-14px_rgb(40_30_60/.35)] has-[[aria-invalid]]:shadow-[0_0_0_1.5px_#9a3b2b] at-most-767:basis-auto">
          <AtSign aria-hidden className="size-[18px] shrink-0 text-brand-text" strokeWidth={2.2} />
          <input
            aria-describedby={noticeId}
            aria-invalid={invalid || undefined}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            className="h-full min-w-0 flex-1 bg-transparent pl-[6px] text-[17px] tracking-[-.01em] text-valley-ink outline-none placeholder:text-[#ada597]"
            enterKeyHint="go"
            id={id}
            inputMode="text"
            maxLength={120}
            name="username"
            onChange={(event) => onChange(event.target.value)}
            placeholder={t("card.form.placeholder")}
            spellCheck={false}
            type="text"
            value={draft}
          />
        </div>
        <CardButton busy={busy} className="h-[52px] px-[22px] text-[15px] at-most-767:w-full" type="submit">{submitLabel ?? t("card.make")}</CardButton>
      </div>
    </form>
  );
}
