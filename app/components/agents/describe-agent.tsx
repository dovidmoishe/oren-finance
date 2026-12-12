"use client";

import { useId, useState } from "react";
import { SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";

/** One box for a new agent in the user's own words; Oren builds it in chat. */
export function DescribeAgent({ canAsk, onDescribe }: { canAsk: boolean; onDescribe: (idea: string) => void }) {
  const { t } = useI18n();
  const id = useId();
  const [idea, setIdea] = useState("");
  const submit = () => {
    if (!canAsk || !idea.trim()) return;
    onDescribe(idea);
    setIdea("");
  };
  return (
    <form
      className="rounded-2xl border border-border bg-panel p-4 sm:p-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label className="text-sm font-semibold" htmlFor={id}>{t("agents.describe.title")}</label>
      <textarea
        className="mt-2 block min-h-20 w-full resize-y rounded-xl border border-border bg-panel-subtle px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-2 focus-visible:border-foreground/40"
        id={id}
        maxLength={1000}
        onChange={(event) => setIdea(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={t("agents.describe.placeholder")}
        value={idea}
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">{t("agents.describe.note")}</p>
        <Button disabled={!canAsk || !idea.trim()} size="sm" type="submit" variant="primary">
          <SparklesIcon className="size-4" aria-hidden />{t("agents.describe.submit")}
        </Button>
      </div>
    </form>
  );
}
