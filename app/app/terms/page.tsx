// DRAFT pending legal review. Not reviewed by a lawyer. Do not treat as final.
import type { Metadata } from "next";
import { LegalDocument } from "@/components/landing/legal-document";
import { TERMS_DESCRIPTION, TERMS_TITLE, pageMetadata, withSiteName } from "@/lib/seo";
import { TERMS_INTRO, TERMS_PATH, TERMS_SECTIONS, TERMS_UPDATED } from "./terms-content";

export const metadata: Metadata = pageMetadata({
  title: TERMS_TITLE,
  description: TERMS_DESCRIPTION,
  path: TERMS_PATH,
  socialTitle: withSiteName(TERMS_TITLE),
  socialDescription: TERMS_DESCRIPTION,
});

export default function TermsPage() {
  return <LegalDocument intro={TERMS_INTRO} sections={TERMS_SECTIONS} title={TERMS_TITLE} updated={TERMS_UPDATED} />;
}
