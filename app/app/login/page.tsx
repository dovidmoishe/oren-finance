import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ChunkLoadRecovery } from "@/components/chunk-load-recovery";
import { PersonalizedIntl } from "@/i18n/personalized-intl";
import { T } from "@/i18n/t";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { LoginShowcase } from "./login-showcase";
import { SignInPanel } from "./sign-in-panel";

export const metadata: Metadata = { title: "Sign in", robots: PRIVATE_ROBOTS };

/** Grain, the mist that holds the headline, and the frame lines, all over the painting. */
function LoginBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-20">
      <div className="absolute inset-0 hidden bg-[radial-gradient(ellipse_50%_44%_at_64%_22%,var(--color-valley-mist)_10%,transparent)] opacity-90 lg:block" />
      <div className="absolute inset-x-0 top-0 h-48 bg-linear-to-b from-valley-mist/45 to-transparent" />
      <svg className="absolute inset-0 size-full opacity-[0.22] mix-blend-soft-light">
        <filter id="login-grain">
          <feTurbulence baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" type="fractalNoise" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect filter="url(#login-grain)" height="100%" width="100%" />
      </svg>
      <div className="hidden lg:block [&>span]:absolute [&>span]:bg-white/55">
        <span className="inset-x-0 top-14 h-px" />
        <span className="inset-x-0 bottom-14 h-px" />
        <span className="inset-y-0 left-14 w-px" />
        <span className="inset-y-0 right-14 w-px" />
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <PersonalizedIntl>
      <ChunkLoadRecovery />
      <main className="relative isolate flex min-h-svh flex-col justify-end overflow-hidden bg-valley-ground px-4 pb-4 pt-[26svh] text-valley-ink sm:items-center sm:justify-center sm:p-10 lg:grid lg:grid-cols-[clamp(25rem,32vw,34rem)_minmax(0,1fr)] lg:items-stretch lg:p-14">
        {/* Mirrored so the pine stands behind the panel and the quiet sky and lake hold the headline. */}
        <Image
          alt=""
          src="/landing/login-valley.webp"
          fill
          priority
          sizes="100vw"
          className="-z-30 -scale-x-100 object-cover object-[84%_center] lg:object-center"
        />
        <LoginBackdrop />
        <section
          aria-label="Oren sign in"
          className="flex w-full flex-col rounded-3xl bg-white px-7 pb-7 pt-9 shadow-xl/10 sm:max-w-[26rem] sm:px-10 sm:pt-11 lg:max-w-none lg:rounded-none lg:px-12 lg:pb-9 lg:pt-12 lg:shadow-lg/5"
        >
          <div className="mx-auto flex w-full max-w-[21rem] flex-col items-center lg:my-auto">
            <Link href="/" aria-label="Oren home" className="mb-6 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus">
              <OrenLogo interactive size={56} />
            </Link>
            <div className="w-full">
              <SignInPanel />
            </div>
          </div>
          <p className="mt-10 flex items-center justify-center gap-2 text-sm text-muted">
            <T k="login.protectedBy" />
            <Image src="/integrations/privy-wordmark.svg" alt="Privy" width={63} height={14} className="h-3.5 w-auto opacity-60" />
          </p>
        </section>
        <LoginShowcase />
      </main>
    </PersonalizedIntl>
  );
}
