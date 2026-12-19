"use client";

import { useState, type FormEvent } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { RestoreActions, restoreBlocked } from "@/components/auth/restore-actions";
import { Button } from "@/components/ui";
import { useT } from "@/i18n/i18n";
import { usePreferencesQuery, useSavePreferences } from "@/hooks/queries/preferences";
import { defaultPreferences, sectorIds, type InterestId, type Preferences } from "@/services/preferences-service";
import { EmailChoices, SectorChoices } from "./preference-fields";
import { TelegramSettings } from "./telegram-settings";

export function PreferencesSettings() {
  const auth = useOrenAuth();
  const t = useT();
  return (
    <section aria-labelledby="settings-preferences-title" className="space-y-4">
      <div><h2 className="font-display text-xl font-semibold" id="settings-preferences-title">{t("preferences.title")}</h2><p className="mt-1 text-sm leading-6 text-muted">{t("preferences.followDetail")}</p></div>
      <div className="rounded-2xl border border-border p-4 @lg:p-5">
        {restoreBlocked(auth) ? <RestoreActions signInLabel={t("account.signIn")} /> : !auth.ready ? (
          <p role="status">{t("account.loading")}</p>
        ) : auth.authenticated && auth.userId ? (
          <><PreferencesForm key={`${auth.userId}:${auth.email ?? ''}`} userId={auth.userId} getAccessToken={auth.getAccessToken} />{!auth.email && <Button className="mt-4" size="sm" disabled={auth.busy} onClick={auth.linkEmail}>{t('walletAuth.addEmail')}</Button>}</>
        ) : (
          <Button type="button" variant="primary" disabled={!auth.configured} onClick={auth.open}>{t("account.signIn")}</Button>
        )}
      </div>
      {auth.authenticated && auth.userId && <TelegramSettings userId={auth.userId} getAccessToken={auth.getAccessToken} />}
    </section>
  );
}

function PreferencesForm({ userId, getAccessToken }: {
  userId: string;
  getAccessToken: () => Promise<string | null>;
}) {
  const t = useT();
  const preferences = usePreferencesQuery(userId, getAccessToken);
  if (!preferences.data) {
    return preferences.isError ? (
      <div className="space-y-3">
        <p role="alert" className="text-negative">{t("preferences.loadError")}</p>
        <Button type="button" variant="secondary" onClick={() => void preferences.refetch()}>{t("preferences.retry")}</Button>
      </div>
    ) : <p role="status">{t("account.loading")}</p>;
  }
  const { preferences: saved, emailEligible, supportedInterests } = preferences.data;
  return (
    <PreferencesEditor
      availableInterests={supportedInterests ?? sectorIds}
      eligible={emailEligible}
      getAccessToken={getAccessToken}
      initial={saved ?? defaultPreferences()}
      userId={userId}
    />
  );
}

/** Edits a local draft of the loaded preferences; saving replaces it with the server's copy. */
function PreferencesEditor({ userId, getAccessToken, initial, eligible, availableInterests }: {
  userId: string;
  getAccessToken: () => Promise<string | null>;
  initial: Preferences;
  eligible: boolean;
  availableInterests: readonly InterestId[];
}) {
  const t = useT();
  const [draft, setDraft] = useState(initial);
  const [edited, setEdited] = useState(false);
  const saveMutation = useSavePreferences(userId, getAccessToken);
  const status = saveMutation.isPending ? "saving" : edited || saveMutation.isIdle ? "idle" : saveMutation.isError ? "error" : "saved";

  function save(event: FormEvent) {
    event.preventDefault();
    if (saveMutation.isPending) return;
    setEdited(false);
    saveMutation.mutate({
      ...draft,
      morningBrief: eligible && draft.morningBrief,
      breakingNews: eligible && draft.breakingNews,
      tradeReceipts: eligible && Boolean(draft.tradeReceipts),
      timeZone: draft.timeZone.trim(),
    }, {
      onSuccess: ({ preferences }) => {
        if (preferences) setDraft(preferences);
      },
    });
  }

  function edit(next: Preferences) {
    setDraft(next);
    setEdited(true);
  }

  const inputClass = "mt-1 block w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";
  return (
    <form onSubmit={save}>
      <fieldset disabled={status === "saving"} className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="font-semibold">{t("preferences.followTitle")}</legend>
          <SectorChoices value={draft.sectors} availableInterests={availableInterests} onChange={(sectors) => edit({ ...draft, sectors })} />
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="font-semibold">{t("preferences.emailTitle")}</legend>
          <EmailChoices value={draft} onChange={edit} eligible={eligible} />
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            {t("preferences.briefTime")}
            <input className={inputClass} type="time" value={draft.briefTime} required onChange={(event) =>
              edit({ ...draft, briefTime: event.target.value })
            } />
          </label>
          <label className="text-sm font-medium">
            {t("preferences.timeZone")}
            <input
              className={inputClass}
              list="brief-time-zones"
              value={draft.timeZone}
              required
              maxLength={80}
              placeholder="America/New_York"
              onChange={(event) => edit({ ...draft, timeZone: event.target.value })}
            />
            <datalist id="brief-time-zones">
              <option value="UTC" />
              {Intl.supportedValuesOf?.("timeZone").map((zone) => <option key={zone} value={zone} />)}
            </datalist>
          </label>
        </div>
        <Button type="submit" variant="primary">{t(status === "saving" ? "preferences.saving" : "preferences.save")}</Button>
      </fieldset>
      {status === "saved" && <p className="mt-3 text-sm" role="status">{t("preferences.saved")}</p>}
      {status === "error" && <p className="mt-3 text-sm text-negative" role="alert">{t("preferences.saveError")}</p>}
    </form>
  );
}
