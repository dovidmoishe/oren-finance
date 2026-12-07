import Link from "next/link";
import { useI18n } from "@/i18n/i18n";
import { mcpEnrollmentLinks } from "@/services/mcp-enrollment-flow";

export function ConnectionNextStep({ uid }: { uid?: string }) {
  const { t } = useI18n();
  const { connection } = mcpEnrollmentLinks(uid);
  return <div className="mt-5 rounded-2xl border border-border p-5">
    <h3 className="font-medium">{t("grant.nextStepTitle")}</h3>
    <p className="mt-2 text-sm text-muted">{t("grant.nextStepBody")}</p>
    {connection ? <Link className={`trade-grant-primary mt-4 inline-flex`} href={connection}>{t("grant.nextStepContinue")}</Link>
      : <p className="mt-3 text-sm">{t("grant.nextStepReturn")}</p>}
  </div>;
}
