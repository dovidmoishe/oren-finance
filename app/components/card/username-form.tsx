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
      <label className="mb-[8px] block text-[13px] font-medium text-[#474139]" htmlFor={id}>{t("card.form.label")}</label>
      <div className="flex w-full gap-[10px] at-most-767:flex-col">
        <div className="flex h-11 min-w-0 flex-1 items-center rounded-full bg-white pl-[16px] pr-[6px] shadow-[0_0_0_1px_rgb(40_30_60/.12),0_1px_2px_rgb(23_23_23/.06)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--focus)] has-[[aria-invalid]]:shadow-[0_0_0_1px_#9a3b2b]">
          <AtSign aria-hidden className="size-[15px] shrink-0 text-valley-muted" />
          <input
            aria-describedby={noticeId}
            aria-invalid={invalid || undefined}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            className="h-full min-w-0 flex-1 bg-transparent pl-[4px] text-[15px] text-valley-ink outline-none placeholder:text-[#a59e93]"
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
        <CardButton busy={busy} className="at-most-767:w-full" type="submit">{submitLabel ?? t("card.make")}</CardButton>
      </div>
    </form>
  );
}
