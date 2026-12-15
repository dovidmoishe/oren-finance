import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WrappedNav } from "@/components/wrapped/wrapped-nav";
import { LandingFooter } from "@/components/landing/landing-footer";
import { SharedWrapped } from "@/components/wrapped/shared-wrapped";
import { pageMetadata, PRIVATE_ROBOTS } from "@/lib/seo";
import { countOf, kindWords, personaCopy, possessive, shortName, wrappedImagePath, wrappedKindParam, wrappedPath } from "@/lib/wrapped";
import { fetchWrapped } from "@/lib/wrapped-server";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string | string[] }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const { kind } = await searchParams;
  const wrapped = await fetchWrapped(id, { kind: wrappedKindParam(kind) });
  if (!wrapped) return { title: "Wrapped not found", robots: PRIVATE_ROBOTS };
  const { stats } = wrapped;
  const persona = personaCopy(stats).title;
  return pageMetadata({
    title: `${possessive(shortName(wrapped))} ${stats.year} in ${kindWords(stats.kind).market}, wrapped`,
    description: `${stats.trades} trades, ${countOf(stats.stocks, stats.kind)}, and a trader type: ${persona}. Get your Oren Wrapped.`,
    path: wrappedPath(wrapped.id),
    image: { url: wrappedImagePath(wrapped.id), width: 1200, height: 630, alt: `${possessive(shortName(wrapped))} Oren Wrapped ${stats.year}: ${persona}` },
    // Shared links are for people, not search results.
    robots: PRIVATE_ROBOTS,
  });
}

export default async function SharedWrappedPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { kind } = await searchParams;
  const wrapped = await fetchWrapped(id, { kind: wrappedKindParam(kind) });
  if (wrapped === null) notFound();

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-[#111110]">
      <WrappedNav />
      <main className="mx-auto max-w-[1280px] px-[48px] pb-[110px] pt-[24px] at-most-1023:px-[32px] at-most-767:px-[16px] at-most-767:pb-[70px]">
        {wrapped ? (
          <SharedWrapped wrapped={wrapped} />
        ) : (
          <div className="mx-auto max-w-[520px] py-[120px] text-center" role="status">
            <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]">This Wrapped is taking a moment.</h1>
            <p className="mt-3 text-[15px] leading-[1.6] text-valley-muted">Oren couldn&apos;t load it just now. Refresh in a few seconds.</p>
          </div>
        )}
      </main>
      <LandingFooter />
    </div>
  );
}
