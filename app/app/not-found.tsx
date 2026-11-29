import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ButtonLink } from "@/components/ui";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LaunchArrow } from "@/components/landing/launch-arrow";
import { SiteNav } from "@/components/landing/site-nav";
import { PRIVATE_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = { title: "Page not found", robots: PRIVATE_ROBOTS };

/** Branded 404 for any unknown URL, in the same style as the site's painted heroes. */
export default function NotFound() {
  return <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-valley-ink" id="top">
    <SiteNav />
    <main className="mx-auto max-w-[1280px] px-[48px] pb-[96px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px] at-most-767:pb-[64px]">
      <section aria-labelledby="not-found-heading" className="autonomous-hero relative isolate overflow-hidden rounded-[28px] bg-[#fbf8f3] px-[24px] pb-[72px] pt-[80px] text-center at-most-767:rounded-[22px] at-most-767:pb-[48px] at-most-767:pt-[52px]">
        <Image alt="" aria-hidden className="pointer-events-none -z-2 object-cover object-[center_55%] at-most-767:object-[84%_center]" fill priority sizes="(max-width: 767px) 220vw, 1184px" src="/landing/lost-trail.webp" />
        <span aria-hidden className="autonomous-veil pointer-events-none absolute inset-0 -z-1" />
        <div className="mx-auto flex max-w-[560px] flex-col items-center">
          <OrenLogo className="size-[60px]!" interactive size={60} />
          <h1 className="mt-[22px] text-[clamp(2.4rem,5vw,4rem)] font-medium leading-[1] tracking-[-.055em] text-balance" id="not-found-heading">This page wandered off.<span className="block text-[#6f685e]">Let’s get you back.</span></h1>
          <p className="mt-[20px] max-w-[420px] text-pretty text-[16px] leading-[1.6] text-[#474139] at-most-767:text-[15px]">The link may be old or mistyped.</p>
          <div className="mt-[28px] flex flex-wrap items-center justify-center gap-x-[24px] gap-y-[12px]">
            <ButtonLink className="h-12 rounded-full px-5 text-[14px] font-medium" href="/" variant="primary">Back home <LaunchArrow /></ButtonLink>
            <Link className="landing-market-link" href="/app/markets">Browse markets</Link>
          </div>
        </div>
      </section>
    </main>
    <LandingFooter />
  </div>;
}
