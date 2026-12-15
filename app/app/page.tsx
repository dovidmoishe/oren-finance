
import { FairScaleMark } from "@/components/brand/fairscale-mark";
import { ArrowUpRight as ArrowUpRightIcon, Download as DownloadIcon } from "lucide-react";

import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LaunchArrow } from "@/components/landing/launch-arrow";
import { ButtonLink } from "@/components/ui";
import { IntegrationLogos, ProductFoundations } from "@/components/landing/product-foundations";
import { RidgelineHero } from "@/components/landing/ridgeline-hero";
import { AgentChatDemo } from "@/components/landing/agent-chat-demo";
import { FairScaleReviews } from "@/components/landing/fairscale-reviews";
import { LandingFaqCta } from "@/components/landing/landing-faq-cta";
import { LANDING_FAQ } from "@/components/landing/landing-faq-data";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PopularStocks } from "@/components/seo/popular-stocks";
import { EdgeBlur } from "@/components/landing/edge-blur";
import { JsonLd } from "@/components/seo/json-ld";
import { DEFAULT_DESCRIPTION, HOME_TITLE, faqJsonLd, pageMetadata, siteJsonLd } from "@/lib/seo";
import { getCommunityCount } from "@/lib/community";
import { SiteNav } from "@/components/landing/site-nav";
import { LandingMotion } from "@/components/landing/landing-motion";

export const metadata = pageMetadata({
  title: { absolute: HOME_TITLE },
  description: DEFAULT_DESCRIPTION,
  path: "/",
  socialTitle: HOME_TITLE,
  socialDescription: DEFAULT_DESCRIPTION,
});

/** Abstract avatars in the painting's colors. Real people's faces are never shown here. */
const COMMUNITY_TONES = ["from-valley-sky to-valley-bloom", "from-valley-lavender to-brand-soft", "from-valley-sun to-valley-sky", "from-valley-meadow/70 to-valley-sun"];

function CommunityLine({ count }: { count: number }) {
  return <p className="mx-auto mt-[28px] flex w-fit items-center gap-[12px] rounded-full bg-white py-[6px] pl-[6px] pr-[16px] text-[14px] text-valley-muted shadow-soft at-most-767:mt-[20px] at-most-767:text-[13px]" data-community-count={count}>
    <span aria-hidden className="flex">
      {COMMUNITY_TONES.map((tone, index) => <span className={`-ml-[8px] size-[26px] rounded-full bg-linear-135 ring-2 ring-white first:ml-0 ${tone}`} key={index} />)}
    </span>
    <span>Join <strong className="font-medium text-valley-ink">{count.toLocaleString("en-US")}+</strong> traders</span>
  </p>;
}

export default async function Home() {
  const [community, t] = await Promise.all([getCommunityCount(), getTranslations("landing")]);
  return (
    <div id="top" className="relative min-h-screen overflow-x-clip bg-paper-50 text-paper-900">
      <JsonLd data={siteJsonLd()} />
      <JsonLd data={faqJsonLd(LANDING_FAQ)} />
      <SiteNav />

      <main>
        <section aria-labelledby="hero-heading" className="mx-auto max-w-[1280px] px-[48px] pb-[72px] pt-[30px] at-most-1023:px-[32px] at-most-767:px-[20px] at-most-767:pb-[48px] at-most-767:pt-[22px]">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-[48px] gap-y-[22px] pb-[34px] at-most-767:grid-cols-1 at-most-767:pb-[26px]">
            <h1
              className="max-w-[820px] text-[clamp(2.5rem,4.6vw,4.25rem)] font-medium leading-[.98] tracking-[-.06em] text-balance"
              data-motion="hero-title"
              id="hero-heading"
            >
              Trade tokenized stocks.{" "}<span className="block text-paper-600">With an AI agent.</span>
            </h1>
            <div className="w-[330px] pb-[6px] at-most-767:w-auto at-most-767:pb-0">
              <p data-motion="hero-fade" className="text-[15px] leading-[1.65] tracking-[-.015em] text-pretty text-paper-600 at-most-767:text-[14px]">Research a stock, review a trade in your wallet, or let your agent trade within limits you set.</p>
              <div data-motion="hero-fade" className="mt-[20px] flex flex-wrap items-center gap-[24px] at-most-767:gap-[20px]">
                <ButtonLink href="/app" id="launch-oren-cta" size="xl" variant="primary">
                  Launch Oren <LaunchArrow />
                </ButtonLink>
                <Link className="landing-market-link" href="/app/markets">Explore markets <span aria-hidden><ArrowUpRightIcon size={16} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" /></span></Link>
                <a className="landing-market-link" href="/android">{t("androidApp")} <span aria-hidden><DownloadIcon size={16} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" /></span></a>
                <a href="#fairwidget" className="inline-flex items-center gap-2 text-sm font-medium text-valley-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-4">
                  <FairScaleMark /> {t("reviewsLink")}
                </a>
              </div>
            </div>
          </div>
          <RidgelineHero />
          {community ? <CommunityLine count={community} /> : null}
        </section>
        <IntegrationLogos />
        <hr className="lab-rule" />
        <AgentChatDemo />
        <hr className="lab-rule" />
        <ProductFoundations
          heading={t("tools")}
          open={t("open")}
          copy={{
            budget: { title: t("budgetTitle"), text: t("budgetText") },
            markets: { title: t("marketsTitle"), text: t("marketsText") },
            limit: { title: t("limitTitle"), text: t("limitText") },
            portfolio: { title: t("portfolioTitle"), text: t("portfolioText") },
            clients: { title: t("clientsTitle"), text: t("clientsText") },
          }}
        />
        <hr className="lab-rule" />
        <FairScaleReviews />
        <hr className="lab-rule" />
        <LandingFaqCta />
        <PopularStocks />
      </main>
      <LandingFooter />
      <LandingMotion />
      {/* Without JavaScript, GSAP never reveals the hero; show it as it is. */}
      <noscript><style>{`[data-motion]{visibility:visible!important;clip-path:none!important}`}</style></noscript>
      <EdgeBlur />
    </div>
  );
}
