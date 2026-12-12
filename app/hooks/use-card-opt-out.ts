"use client";

import { useCallback, useState } from "react";
import { useOptOutXCard } from "@/hooks/queries/x-card";
import { readHandle } from "@/lib/x-card";
import { ApiError } from "@/services/api-client";

export type OptOutOutcome =
  | { kind: "done"; username: string }
  /** The typed text can't be an X username (the local hint, or the server's 400). */
  | { kind: "invalid" }
  /** The API's per-address request limit (429). */
  | { kind: "limited" }
  | { kind: "error" };

/** What the last opt-out ended in. Pure. */
export function optOutOutcome(state: { invalid: boolean; error: unknown; done: boolean; username: string | undefined }): OptOutOutcome | undefined {
  if (state.invalid) return { kind: "invalid" };
  if (state.error instanceof ApiError && state.error.status === 400) return { kind: "invalid" };
  if (state.error instanceof ApiError && state.error.status === 429) return { kind: "limited" };
  if (state.error) return { kind: "error" };
  if (state.done && state.username) return { kind: "done", username: state.username };
  return undefined;
}

/** The /card/opt-out form: type a handle, opt it out of cards, say how it went. */
export function useCardOptOut() {
  const [draft, setDraftText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const optOut = useOptOutXCard();
  const { mutate, reset, isPending } = optOut;

  const setDraft = useCallback(
    (value: string) => {
      setDraftText(value);
      setInvalid(false);
      if (!isPending) reset();
    },
    [isPending, reset],
  );

  const submit = useCallback(() => {
    if (isPending) return;
    reset();
    const username = readHandle(draft);
    setInvalid(!username);
    if (username) mutate(username);
  }, [draft, isPending, mutate, reset]);

  const outcome = optOutOutcome({ invalid, error: optOut.error, done: optOut.isSuccess, username: optOut.variables });
  return { draft, setDraft, submit, busy: isPending, outcome };
}
