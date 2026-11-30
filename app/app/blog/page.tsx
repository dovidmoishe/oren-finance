import { GuideCover } from "./guide-cover";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { NVIDIA_GUIDE_PATH, pageMetadata } from "@/lib/seo";
import { guideTitle, guideSummary } from "./walkthrough";

export const metadata = pageMetadata({
  title: "Oren Blog",
  description: "Practical guides to trading tokenized stocks on Solana with Oren.",
  path: "/blog",
});

export default function BlogPage() {
  return (
    <>
      <header className="mb-7 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-b border-valley-ink pb-5 sm:mb-10 sm:pb-7">
        <h1 className="font-serif text-[clamp(3.5rem,8vw,7rem)] leading-none tracking-[-.065em]">Oren Blog</h1>
        <p className="max-w-xs text-sm text-valley-muted">Trading guides from the Oren team</p>
      </header>
      <article>
        <Link href={NVIDIA_GUIDE_PATH} className="group grid items-center gap-7 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-8 md:grid-cols-[1.22fr_1fr] md:gap-12 lg:gap-16">
          <GuideCover />
          <div>
            <div className="flex items-center gap-3 text-xs text-valley-muted">
              <span>Trading guide</span><span aria-hidden>·</span><time dateTime="2026-11-30">Nov 30, 2026</time>
            </div>
            <h2 className="my-4 max-w-[18ch] text-pretty font-serif text-[clamp(2.35rem,4.1vw,3.85rem)] leading-[1.03] tracking-[-.045em]">{guideTitle}</h2>
            <p className="max-w-sm text-base leading-relaxed text-valley-muted">{guideSummary}</p>
            <span className="mt-7 inline-flex items-center gap-2 border-b border-current pb-1 text-sm font-medium">Read the guide <ArrowUpRight aria-hidden size={16} className="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" /></span>
          </div>
        </Link>
      </article>
    </>
  );
}
