// DRAFT pending legal review. Not reviewed by a lawyer. Do not treat as final.
import type { Metadata } from "next";
import { CookieSettingsButton } from "@/components/consent/cookie-consent";
import { LegalDocument } from "@/components/landing/legal-document";
import { PRIVACY_DESCRIPTION, PRIVACY_TITLE, pageMetadata, withSiteName } from "@/lib/seo";
import { PRIVACY_INTRO, PRIVACY_PATH, PRIVACY_SECTIONS, PRIVACY_UPDATED } from "./privacy-content";

export const metadata: Metadata = pageMetadata({
  title: PRIVACY_TITLE,
  description: PRIVACY_DESCRIPTION,
  path: PRIVACY_PATH,
  socialTitle: withSiteName(PRIVACY_TITLE),
  socialDescription: PRIVACY_DESCRIPTION,
});

export default function PrivacyPage() {
  return <LegalDocument intro={PRIVACY_INTRO} sections={PRIVACY_SECTIONS} title={PRIVACY_TITLE} updated={PRIVACY_UPDATED}>
    <p className="border-t border-valley-line pt-[24px] text-[14px] text-valley-muted">
      Change your analytics choice: <CookieSettingsButton className="inline-flex min-h-[32px] items-center font-medium text-brand-text underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">Cookie settings</CookieSettingsButton>
    </p>
  </LegalDocument>;
}
