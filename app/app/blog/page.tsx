import Image from "next/image";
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
      <h1 className="mb-10 text-5xl font-medium tracking-tight sm:text-7xl">Oren Blog</h1>
      <article className="border-y border-valley-line py-7">
        <Link href={NVIDIA_GUIDE_PATH} className="group grid items-center gap-7 rounded-sm focus-visible:outline-2 sm:grid-cols-2">
          <Image src="/landing/trading-steps/review-trade-v2.webp" alt="" width={960} height={640} className="w-full rounded-xl" />
          <div>
            <h2 className="text-balance text-3xl font-medium tracking-tight group-hover:underline sm:text-4xl">{guideTitle}</h2>
            <p className="mt-4 leading-relaxed text-valley-muted">{guideSummary}</p>
            <span className="mt-6 inline-flex items-center gap-1 text-sm font-medium">Read the guide <ArrowUpRight aria-hidden size={16} /></span>
          </div>
        </Link>
      </article>
    </>
  );
}
