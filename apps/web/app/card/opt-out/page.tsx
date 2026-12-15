import type { Metadata } from "next";
import { CardNav } from "@/components/card/card-nav";
import { CardOptOut } from "@/components/card/card-opt-out";
import { ChunkLoadRecovery } from "@/components/chunk-load-recovery";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { pageMetadata, PRIVATE_ROBOTS } from "@/lib/seo";
import { CARD_OPT_OUT_PATH } from "@/lib/x-card";
import { AppProviders } from "../../providers";

export const metadata: Metadata = pageMetadata({
  title: "Keep a handle off Oren cards",
  description: "Opt an X username out of Oren cards: its cards are deleted, it leaves the wall and Oren stops reading its public posts.",
  path: CARD_OPT_OUT_PATH,
  // A tool page, linked from the wall, not a search result.
  robots: PRIVATE_ROBOTS,
});

export default function CardOptOutPage() {
  return (
    <PersonalizedIntl>
      <ChunkLoadRecovery />
      <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
        <CardNav />
        <main className="mx-auto max-w-[1280px] px-[48px] pb-[96px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px] at-most-767:pb-[64px]">
          <div className="relative isolate py-[56px] at-most-767:py-[28px]">
            <AppProviders bare>
              <CardOptOut />
            </AppProviders>
          </div>
        </main>
        <LandingFooter />
      </div>
    </PersonalizedIntl>
  );
}
