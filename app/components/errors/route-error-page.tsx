"use client";

import { ChevronLeft as ChevronLeftIcon, RefreshCw as RefreshCwIcon } from "lucide-react";

import Link from "next/link";
import { OrenLogo } from "@/components/brand/oren-logo";
import { Button } from "@/components/ui";
import { useT } from "@/i18n/i18n";

export interface RouteErrorCopy {
  eyebrow: string;
  title: string;
  description: string;
  tryAgain: string;
  back: string;
  note: string;
  imageAlt: string;
}

/**
 * The global error boundary replaces the root layout, so it renders without the
 * translation provider. It shows this English copy; routes inside the app pass
 * their translated copy from `useRouteErrorCopy`.
 */
export const ENGLISH_ROUTE_ERROR_COPY: RouteErrorCopy = {
  eyebrow: "Temporary detour",
  title: "We lost the trail for a moment.",
  description: "Oren couldn’t finish loading this page. If you were submitting a trade, check your wallet activity before trying again.",
  tryAgain: "Try again",
  back: "Back to dashboard",
  note: "Oren proposes. Your wallet approves. A page error does not tell us whether a transaction was submitted.",
  imageAlt: "A sunrise path pausing at a quiet break before continuing toward the mountains",
};

/** The error page copy in the visitor's language. Needs the translation provider. */
export function useRouteErrorCopy(): RouteErrorCopy {
  const t = useT();
  return {
    eyebrow: t("errors.eyebrow"),
    title: t("errors.title"),
    description: t("errors.description"),
    tryAgain: t("errors.tryAgain"),
    back: t("errors.back"),
    note: t("errors.note"),
    imageAlt: t("errors.imageAlt"),
  };
}

interface RouteErrorPageProps {
  reset?: () => void;
  embedded?: boolean;
  copy?: RouteErrorCopy;
}

export function RouteErrorPage({
  reset,
  embedded = false,
  copy = ENGLISH_ROUTE_ERROR_COPY,
}: RouteErrorPageProps) {
  const Container = embedded ? "div" : "main";
  return (
    <Container className="min-h-screen bg-valley-mist p-3 text-valley-ink sm:p-5">
      <section className="relative mx-auto grid min-h-[calc(100vh-24px)] max-w-[1540px] overflow-hidden rounded-[30px] border border-valley-line bg-valley-ground shadow-[0_24px_80px_rgb(54_43_28/0.08)] sm:min-h-[calc(100vh-40px)] lg:grid-cols-[minmax(420px,0.78fr)_minmax(520px,1.22fr)]">
        <div className="relative z-10 flex flex-col p-7 sm:p-10 lg:p-14 xl:p-20">
          <Link className="inline-flex w-fit items-center gap-2" href="/">
            <OrenLogo className="h-9 w-9" size={36} />
            <span className="font-display text-xl font-semibold">Oren</span>
          </Link>

          <div className="my-auto max-w-xl py-16">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-brand-text">{copy.eyebrow}</p>
            <h1 className="mt-5 text-pretty font-display text-[clamp(3rem,6vw,6.6rem)] font-semibold leading-[0.88] tracking-[-0.065em]">
              {copy.title}
            </h1>
            <p className="mt-7 max-w-lg text-base leading-7 text-valley-muted sm:text-lg">{copy.description}</p>
            <div className="mt-9 flex flex-wrap gap-3">
              {reset ? (
                <Button size="xl" onClick={reset} variant="primary">
                  <RefreshCwIcon color="currentColor" size={17} strokeWidth={1.5} />
                  {copy.tryAgain}
                </Button>
              ) : null}
              <Button size="xl" href="/app" variant="secondary">
                <ChevronLeftIcon color="currentColor" size={17} strokeWidth={1.5} />
                {copy.back}
              </Button>
            </div>
          </div>

          <p className="text-xs leading-5 text-valley-muted/85">{copy.note}</p>
        </div>

        <div className="relative min-h-[42vh] overflow-hidden border-t border-valley-line lg:min-h-0 lg:border-l lg:border-t-0">
          {/* This intentionally bypasses Next image optimization because the
              production VPS cannot load sharp's x64-v2 binary. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt={copy.imageAlt}
            className="absolute inset-0 h-full w-full object-cover object-center lg:object-[58%_center]"
            src="/oren-error-landscape.png"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-valley-ground/30 via-transparent to-valley-ground/15 lg:bg-gradient-to-r lg:from-valley-ground/55 lg:via-transparent lg:to-transparent" />
        </div>
      </section>
    </Container>
  );
}
