import type { Metadata } from "next";
import { CardNav } from "@/components/card/card-nav";
import { CardWall } from "@/components/card/card-wall";
import { ChunkLoadRecovery } from "@/components/chunk-load-recovery";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { pageMetadata, PRIVATE_ROBOTS } from "@/lib/seo";
import { CARD_WALL_PATH } from "@/lib/x-card";
import { AppProviders } from "../../providers";

export const metadata: Metadata = pageMetadata({
  title: "The X card wall",
  description: "X timelines Oren turned into stocks, newest first. Make yours from any X username. For fun, not a recommendation.",
  path: CARD_WALL_PATH,
  // The wall names people's handles: it is for visitors, not search results, like shared cards.
  robots: PRIVATE_ROBOTS,
});

export default function CardWallPage() {
  return (
    <PersonalizedIntl>
      <ChunkLoadRecovery />
      <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
        <CardNav />
        <main className="mx-auto max-w-[1280px] px-[48px] pb-[96px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px] at-most-767:pb-[64px]">
          <div className="relative isolate py-[56px] at-most-767:py-[28px]">
            <AppProviders bare>
              <CardWall />
            </AppProviders>
          </div>
        </main>
        <LandingFooter />
      </div>
    </PersonalizedIntl>
  );
}
