import { notFound } from "next/navigation";
import { benchPublished } from "@/services/bench-publication";
import { evidence } from "./evidence";
import Link from "next/link";
import { ArrowUpRight, Download } from "lucide-react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingFooter } from "@/components/landing/landing-footer";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { messagesFor } from "@/i18n/catalog";
import { IntlErrorProvider } from "@/i18n/intl-error";
import { pageMetadata } from "@/lib/seo";
import { Bench } from "./results";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  if (!(await benchPublished())) return {};
  const t = await getTranslations("bench");
  return pageMetadata({
    title: t("heading"),
    description: t("subtitle"),
    path: "/bench",
  });
}

function Ridge() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 520 245"
      className="pointer-events-none absolute -right-12 top-3 w-[38%] opacity-75 min-[490px]:-right-4 sm:top-0 sm:w-[29%] lg:-right-5 lg:top-0 lg:w-[28%]"
    >
      <defs>
        <linearGradient id="ink">
          <stop stopColor="#b9adff" stopOpacity="0" />
          <stop offset=".3" stopColor="#af99ff" />
          <stop offset=".69" stopColor="#6544d5" />
          <stop offset="1" stopColor="#b39aff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: 51 }, (_, i) => {
        const u = i / 50;
        return (
          <path
            key={i}
            d={`M0 ${155 + 50 * u} C100 ${210 - 100 * u} 110 ${10 + 270 * u} 205 ${121 + 55 * u} S${293 + 82 * u} ${-85 + 230 * u} 406 ${70 + 120 * u} Q465 ${155 + 70 * u} 520 ${80 + 130 * u}`}
            fill="none"
            stroke="url(#ink)"
            strokeWidth="1.1"
          />
        );
      })}
    </svg>
  );
}

/**
 * The request locale (English for marketing pages, see i18n/request.ts), and only the
 * bench namespace reaches the client rather than the whole catalog.
 */
async function BenchMessages({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const { bench } = await messagesFor(locale);
  return (
    <NextIntlClientProvider locale={locale} messages={{ bench }}>
      <IntlErrorProvider>{children}</IntlErrorProvider>
    </NextIntlClientProvider>
  );
}

export default async function Page() {
  if (!(await benchPublished())) notFound();
  const t = await getTranslations("bench");
  return (
    <div className="min-h-screen overflow-x-clip bg-white text-[#18181b]">
      <div className="mx-auto max-w-[1160px] px-5 sm:px-10">
        <header className="flex h-16 items-center justify-between border-b border-border">
          <Link
            href="/"
            aria-label={t("home")}
            className="flex items-center gap-2.5 font-semibold tracking-[.14em]"
          >
            <OrenLogo size={29} className="size-7" />
            OREN
          </Link>
          <div className="flex items-center gap-5 text-sm">
            <Link
              href="/agents"
              className="hidden items-center gap-1 text-zinc-700 hover:text-zinc-950 hover:underline sm:flex"
            >
              {t("agent")}
              <ArrowUpRight size={14} />
            </Link>
            <a
              href="/bench/blind.json"
              download
              className="flex items-center gap-2 rounded-full bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 sm:text-sm"
            >
              <Download size={14} />
              {t("yearData")}
            </a>
          </div>
        </header>
        <section className="relative py-6 sm:py-8">
          <Ridge />
          <h1 className="text-[clamp(2.4rem,10vw,3.4rem)] font-medium leading-none tracking-[-.06em] lg:text-[3.75rem]">
            {t("heading")}
          </h1>
          <p className="relative mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base sm:leading-7">
            {t("intro")}
          </p>
        </section>
        <BenchMessages>
          <Bench data={evidence} />
        </BenchMessages>
      </div>
      <LandingFooter />
    </div>
  );
}
