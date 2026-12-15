"use client";

import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { usePreferencesQuery, useSavePreferences } from "@/hooks/queries/preferences";
import { EmailChoices, SectorChoices } from "@/components/settings/preference-fields";
import { Button } from "@/components/ui";
import { useT } from "@/i18n/i18n";
import { defaultPreferences, sectorIds, type Preferences } from "@/services/preferences-service";
import { LevelSteps } from "@/components/brand/level-steps";

export function PersonalizationDialog({ getAccessToken, onFinish }: {
  getAccessToken: () => Promise<string | null>;
  onFinish: () => void;
}) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { userId } = useOrenAuth();
  const [step, setStep] = useState<"sectors" | "email">("sectors");
  const [draft, setDraft] = useState(defaultPreferences);
  // A failed read keeps the standard sectors, which older APIs still accept.
  const availableInterests = usePreferencesQuery(userId, getAccessToken).data?.supportedInterests ?? sectorIds;
  const saveMutation = useSavePreferences(userId, getAccessToken);
  const saving = saveMutation.isPending;
  const failed = saveMutation.isError;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => heading.current?.focus(), [step]);

  function finish() {
    dialog.current?.close();
    onFinish();
  }

  function save(preferences: Preferences) {
    if (saving) return;
    setDraft(preferences);
    saveMutation.mutate(preferences, { onSuccess: finish });
  }

  return (
    <dialog
      aria-labelledby="personalization-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-3xl border border-border bg-panel p-5 text-foreground shadow-xl backdrop:bg-black/30 sm:p-6"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) finish();
      }}
      ref={dialog}
    >
      {/* Sectors, emails, then the first deposit that opens after this dialog. */}
      <LevelSteps className="mb-4" current={step === "sectors" ? 0 : 1} label={t("preferences.stepOf", { current: step === "sectors" ? 1 : 2, total: 3 })} total={3} />
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} id="personalization-title" className="font-display text-xl font-semibold">
          {t(step === "sectors" ? "preferences.followTitle" : "preferences.emailTitle")}
        </h2>
        <Button type="button" variant="ghost" size="icon" aria-label={t("common.close")} disabled={saving} onClick={finish}>
          <X size={18} aria-hidden="true" />
        </Button>
      </div>

      {step === "sectors" ? (
        <>
          <p className="mb-4 text-sm text-muted">{t("preferences.followDetail")}</p>
          <SectorChoices value={draft.sectors} availableInterests={availableInterests} onChange={(sectors) => setDraft({ ...draft, sectors })} />
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => {
              setDraft({ ...draft, sectors: [] });
              setStep("email");
            }}>{t("preferences.skip")}</Button>
            <Button type="button" variant="primary" onClick={() => setStep("email")}>{t("preferences.continue")}</Button>
          </div>
        </>
      ) : (
        <>
          <fieldset disabled={saving}>
            <EmailChoices eligible value={draft} onChange={setDraft} />
          </fieldset>
          {failed && <p className="mt-3 text-sm text-negative" role="alert">{t("preferences.saveError")}</p>}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => {
              saveMutation.reset();
              setStep("sectors");
            }}>{t("preferences.back")}</Button>
            {failed ? (
              <Button type="button" variant="secondary" onClick={finish}>{t("preferences.continueWithoutSaving")}</Button>
            ) : (
              <Button type="button" variant="secondary" disabled={saving} onClick={() =>
                save({ ...draft, morningBrief: false, breakingNews: false, tradeReceipts: false })
              }>{t("preferences.skipEmails")}</Button>
            )}
            <Button type="button" variant="primary" disabled={saving} onClick={() => save(draft)}>
              {t(saving ? "preferences.saving" : failed ? "preferences.retry" : "preferences.saveContinue")}
            </Button>
          </div>
        </>
      )}
    </dialog>
  );
}
