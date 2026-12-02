import { GuideCover } from "./guide-cover";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { NVIDIA_GUIDE_PATH, pageMetadata } from "@/lib/seo";
import { guideTitle, guideSummary } from "./walkthrough";
import { posts } from "./posts";

export const metadata = pageMetadata({
  title: "Oren Blog",
  description: "Guides, tests and explainers on trading tokenized stocks on Solana with Oren.",
  path: "/blog",
});

export default function BlogPage() {
  return (
    <>
      <header className="mb-7 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-b border-valley-ink pb-5 sm:mb-10 sm:pb-7">
        <h1 className="font-medium text-[clamp(2.75rem,5.5vw,4.75rem)] leading-none tracking-[-.055em]">Oren Blog</h1>
        <p className="max-w-xs text-sm text-valley-muted">Guides and tests from the Oren team</p>
      </header>
      <article>
        <Link href={NVIDIA_GUIDE_PATH} className="group grid items-center gap-7 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-8 md:grid-cols-[1.08fr_1fr] md:gap-12 lg:gap-16">
          <GuideCover />
          <div>
            <div className="flex items-center gap-3 text-xs text-valley-muted">
              <span>Trading guide</span><span aria-hidden>·</span><time dateTime="2026-11-30">Nov 30, 2026</time>
            </div>
            <h2 className="my-4 max-w-[25ch] text-balance font-medium text-[clamp(1.85rem,3vw,2.85rem)] leading-[1.12] tracking-[-.035em]">{guideTitle}</h2>
            <p className="max-w-sm text-base leading-relaxed text-valley-muted">{guideSummary}</p>
            <span className="mt-7 inline-flex items-center gap-2 border-b border-current pb-1 text-sm font-medium">Read the guide <ArrowUpRight aria-hidden size={16} className="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" /></span>
          </div>
        </Link>
      </article>
      <ul className="mt-12 grid gap-x-12 border-t border-valley-ink sm:mt-16 md:grid-cols-2">
        {posts.map((post) => (
          <li key={post.slug} className="border-b border-valley-line">
            <Link href={`/blog/${post.slug}`} className="group block py-6 focus-visible:outline-2 focus-visible:outline-offset-4">
              <h2 className="text-balance font-medium text-2xl leading-snug tracking-tight group-hover:underline group-hover:underline-offset-4">{post.title}</h2>
              <p className="mt-2 text-base leading-relaxed text-valley-muted">{post.summary}</p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
