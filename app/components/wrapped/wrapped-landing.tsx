import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AppProviders } from "@/app/providers";
import { ChunkLoadRecovery } from "@/components/chunk-load-recovery";
import { LandingFooter } from "@/components/landing/landing-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { WrappedCard } from "@/components/wrapped/wrapped-card";
import { WrappedExperience } from "@/components/wrapped/wrapped-experience";
import { WrappedNav } from "@/components/wrapped/wrapped-nav";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { pageMetadata, wrappedJsonLd } from "@/lib/seo";
import { wrappedPath } from "@/lib/wrapped";
import { WRAPPED_LANDINGS, type WrappedLandingVariant } from "@/lib/wrapped-landing";
import { fetchFeatured } from "@/lib/wrapped-server";

const OG_IMAGE = { url: "/wrapped/og", width: 1200, height: 630, alt: "Oren Wrapped: your year in trading, wrapped." };

export function wrappedLandingMetadata(variant: WrappedLandingVariant) {
  const page = WRAPPED_LANDINGS[variant];
  return pageMetadata({
    title: page.title,
    description: page.description,
    path: page.path,
    socialTitle: page.socialTitle,
    socialDescription: page.socialDescription,
    image: OG_IMAGE,
  });
}

/** The other Wrapped pages, linked from each one so crawlers and people find them. */
const SIBLINGS: Array<{ variant: WrappedLandingVariant; label: string; line: string }> = [
  { variant: "crypto", label: "Crypto Wrapped", line: "Every swap on Solana, your number one token and the fees you paid." },
  { variant: "stocks", label: "Tokenized Stocks Wrapped", line: "Your year in xStocks and other tokenized stocks, trade by trade." },
  { variant: "all", label: "Oren Wrapped", line: "Crypto and stocks together, from one wallet scan." },
];

const H2 = "text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]";
const SECTION_X = "mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[20px]";
const ROW = "mt-[40px] flex snap-x snap-mandatory overflow-x-auto px-[max(48px,calc((100vw_-_1184px)/2))] pb-[24px] [scrollbar-width:none] at-most-1023:px-[32px] at-most-767:px-[20px] [&::-webkit-scrollbar]:hidden";

export async function WrappedLandingPage({ variant }: { variant: WrappedLandingVariant }) {
  const page = WRAPPED_LANDINGS[variant];
  const featured = await fetchFeatured();
  const shown = variant === "all" ? featured : featured.filter((feature) => feature.wrapped.stats.kind === variant);
  return (
    <PersonalizedIntl>
      <JsonLd data={wrappedJsonLd({ path: page.path, name: page.appName, description: page.description, image: OG_IMAGE.url, faq: page.questions })} />
      <ChunkLoadRecovery />
      <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]" id="top">
        <WrappedNav />
        <main>
          <section aria-labelledby="wrapped-heading" className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[16px]">
            <AppProviders bare>
              <WrappedExperience hero={page.hero} />
            </AppProviders>
          </section>

          {page.features ? (
            <section aria-labelledby="wrapped-features" className={`${SECTION_X} pt-[72px] at-most-767:pt-[48px]`}>
              <h2 className={H2} id="wrapped-features">
                {page.features.heading[0]}
                <span className="block text-[#8a867e]">{page.features.heading[1]}</span>
              </h2>
              <ul className="mt-[40px] grid grid-cols-3 gap-[8px] at-most-1023:grid-cols-2 at-most-639:grid-cols-1">
                {page.features.items.map((item) => (
                  <li className="rounded-[20px] bg-[#fdfcfa] px-[22px] py-[20px] shadow-[0_0_0_1px_rgb(40_30_60/.06)]" key={item.title}>
                    <h3 className="text-[16px] tracking-[-.02em] text-valley-ink">{item.title}</h3>
                    <p className="mt-[6px] text-pretty text-[14px] leading-[1.7] text-valley-muted">{item.body}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="wrapped-gallery" className="pb-[100px] pt-[72px] at-most-767:pb-[64px] at-most-767:pt-[48px]">
            <div className={SECTION_X}>
              <h2 className={H2} id="wrapped-gallery">
                Every moment, ready to post.
                <span className="block text-[#8a867e]">Save any scene as a story, or the whole year as a video.</span>
              </h2>
            </div>
            <ul className={`${ROW} gap-[16px]`}>
              {page.gallery.items.map((item) => (
                <li className="w-[220px] shrink-0 snap-start at-most-767:w-[180px]" key={item.src}>
                  <Image
                    alt={item.alt}
                    className="aspect-[9/16] w-full rounded-[18px] object-cover shadow-[0_0_0_1px_rgb(20_16_28/.06),0_24px_48px_-28px_rgb(20_16_28/.5)] transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] hover:-translate-y-1.5"
                    height={1280}
                    sizes="220px"
                    src={`${page.gallery.folder}/${item.src}.jpg`}
                    width={720}
                  />
                </li>
              ))}
            </ul>
          </section>

          {shown.length ? (
            <section aria-labelledby="wrapped-featured" className="pb-[100px] at-most-767:pb-[64px]">
              <div className={SECTION_X}>
                <h2 className={H2} id="wrapped-featured">
                  Featured wraps.
                  <span className="block text-[#8a867e]">A few of this year&apos;s cards, shown with their owners&apos; OK.</span>
                </h2>
              </div>
              <ul className={`${ROW} gap-[20px]`}>
                {shown.map((feature) => (
                  <li className="w-[280px] shrink-0 snap-start at-most-767:w-[240px]" key={`${feature.section}-${feature.wrapped.id}-${feature.wrapped.stats.kind}`}>
                    <Link className="block rounded-[24px] transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] hover:-translate-y-1.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand" href={wrappedPath(feature.wrapped.id)}>
                      <WrappedCard wrapped={feature.wrapped} />
                    </Link>
                    {feature.title ? <p className="mt-[12px] text-[14px] tracking-[-.01em] text-valley-muted">{feature.title}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="wrapped-faq" className="mx-auto grid max-w-[1280px] grid-cols-[.8fr_1.4fr] gap-[80px] px-[48px] pb-[80px] at-most-1023:gap-[40px] at-most-1023:px-[32px] at-most-767:grid-cols-1 at-most-767:px-[20px] at-most-767:pb-[56px]">
            <h2 className={H2} id="wrapped-faq">
              Good to know.
            </h2>
            <dl className="grid gap-[8px]">
              {page.questions.map((item) => (
                <div className="rounded-[20px] bg-[#fdfcfa] px-[22px] py-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.06)]" key={item.question}>
                  <dt className="text-[16px] tracking-[-.02em] text-valley-ink">{item.question}</dt>
                  <dd className="mt-[6px] text-pretty text-[14px] leading-[1.7] text-valley-muted">{item.answer}</dd>
                </div>
              ))}
            </dl>
          </section>

          <nav aria-label="More Wrapped" className={`${SECTION_X} pb-[110px] at-most-767:pb-[70px]`}>
            <ul className="grid grid-cols-2 gap-[8px] at-most-767:grid-cols-1">
              {SIBLINGS.filter((sibling) => sibling.variant !== variant).map((sibling) => (
                <li key={sibling.variant}>
                  <Link
                    className="group flex h-full items-start justify-between gap-4 rounded-[20px] bg-[#fdfcfa] px-[22px] py-[20px] shadow-[0_0_0_1px_rgb(40_30_60/.06)] transition-shadow duration-200 hover:shadow-[0_0_0_1px_rgb(40_30_60/.14)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
                    href={WRAPPED_LANDINGS[sibling.variant].path}
                  >
                    <span>
                      <span className="block text-[16px] tracking-[-.02em] text-valley-ink">{sibling.label}</span>
                      <span className="mt-[6px] block text-pretty text-[14px] leading-[1.7] text-valley-muted">{sibling.line}</span>
                    </span>
                    <ArrowUpRight aria-hidden className="mt-0.5 size-4 shrink-0 text-valley-muted transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" strokeWidth={1.75} />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </main>
        <LandingFooter />
      </div>
    </PersonalizedIntl>
  );
}
