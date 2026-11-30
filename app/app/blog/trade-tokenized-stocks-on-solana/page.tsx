import { ArrowLeft } from "lucide-react";
import { GuideCover } from "../guide-cover";
import Image from "next/image";
import Link from "next/link";
import { JsonLd } from "@/components/seo/json-ld";
import { NVIDIA_GUIDE_PATH, blogPostingJsonLd, pageMetadata } from "@/lib/seo";
import { guideTitle, guideSummary } from "../walkthrough";

const date = "2026-11-30";
export const metadata = pageMetadata({
  title: guideTitle,
  description: guideSummary,
  path: NVIDIA_GUIDE_PATH,
  article: { publishedTime: date },
});

function Screenshot({ name, alt, width, height, caption }: {
  name: string; alt: string; width: number; height: number; caption: string;
}) {
  return (
    <figure className="my-7">
      <div className="flex justify-center rounded-xl border border-valley-line bg-valley-ground p-3 sm:p-7">
        <Image src={`/blog/nvidia/${name}.png`} alt={alt} width={width} height={height} className="h-auto max-h-[34rem] w-auto max-w-full object-contain" />
      </div>
      <figcaption className="mt-2 text-sm leading-relaxed text-valley-muted">{caption}</figcaption>
    </figure>
  );
}

export default function NvidiaGuide() {
  return (
    <article>
      <JsonLd data={blogPostingJsonLd(NVIDIA_GUIDE_PATH, { title: guideTitle, summary: guideSummary, date })} />
      <Link href="/blog" className="inline-flex items-center gap-2 text-sm underline-offset-4 hover:underline"><ArrowLeft size={15} aria-hidden /> Oren Blog</Link>
      <header className="my-6 grid items-center gap-6 border-y border-valley-line py-7 md:grid-cols-[1.2fr_1fr] md:gap-12 md:py-10">
        <div>
          <p className="text-sm text-valley-muted">Trading guide · <time dateTime={date}>November 30, 2026</time></p>
          <h1 className="my-5 max-w-[24ch] text-balance font-medium text-[clamp(2rem,3.8vw,3.5rem)] leading-[1.08] tracking-[-.04em]">{guideTitle}</h1>
          <p className="max-w-md text-lg leading-relaxed text-valley-muted">{guideSummary}</p>
          <p className="mt-5 text-sm font-medium">By the Oren team</p>
        </div>
        <GuideCover />
      </header>
      <div className="mt-8 grid gap-8 lg:mt-12 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,42rem)_minmax(0,.6fr)]">
        <nav aria-label="In this guide" className="self-start border-l border-valley-line pl-4 text-sm lg:sticky lg:top-28">
          <p className="mb-2 font-medium">In this guide</p>
          <ul className="space-y-2 text-valley-muted">
            <li><a className="hover:underline" href="#research">Research Nvidia</a></li>
            <li><a className="hover:underline" href="#order">Read the order</a></li>
            <li><a className="hover:underline" href="#wallet">Review in your wallet</a></li>
          </ul>
        </nav>
        <div className="min-w-0 space-y-5 text-[1.075rem] leading-[1.75] [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-12 [&_h2]:scroll-mt-28 [&_h2]:font-medium [&_h2]:text-3xl [&_h2]:leading-tight [&_h2]:tracking-tight">
          <p>Suppose you have 100 USDC on Solana and want to buy tokenized Nvidia only if the price drops. Your agent can research Nvidia and prepare a limit order. With wallet review, you decide whether to sign that order after you see its terms.</p>
          <p>You can follow along in <Link href="/#product">Oren’s public trading demo</Link>. Select <strong>Wallet review</strong> and Nvidia. The screenshots below come from that simulation. You can try each step without connecting a wallet.</p>
          <h2 id="research">Start with a question about Nvidia</h2>
          <p>Ask “What’s happening with Nvidia?” The agent brings the chart, recent price movement and trend into the conversation. In this example the price rose over 24 hours while the daily chart still showed a downtrend. Those observations cover different periods. Neither commits you to an order.</p>
          <Screenshot name="request" width={1040} height={1114} alt="Nvidia research in the Oren demo showing the daily chart and trend." caption="Read the time period beside each number. The chart and price shown here are from the captured session." />
          <h2 id="order">Read the order the agent drafted</h2>
          <p>The example ticket says <strong>Limit buy NVIDIA</strong>. “You pay” is the 100 USDC budget. “Fills at” is the highest price this order allows. At the pictured limit of $125.61, the draft estimates about 0.7961 units of tokenized Nvidia. That estimate is specific to this example. A limit order can remain unfilled.</p>
          <Screenshot name="quote" width={660} height={452} alt="Limit buy draft showing 100 USDC, approximately 0.7961 NVDA and a limit of $125.61." caption="Check the order type first. Here the limit sets a price condition for a future fill." />
          <p>For a real order, check which tokenized version you will receive, its issuer, the route and any fees in the current review. The demo abbreviates the asset to NVDA. The <Link href="/app/stocks/nvidia">Nvidia market page</Link> is a good place to start identifying the asset behind that label.</p>
          <h2 id="wallet">Stop at wallet review</h2>
          <p>Select <strong>Approve in wallet</strong> to open the review. For this limit order, the wallet shows how much USDC the order sets aside. Match the amount and network to the draft. You can stop here or choose <strong>Reject</strong>. On a live wallet-reviewed order, signing authorizes the transaction shown.</p>
          <Screenshot name="wallet" width={1000} height={374} alt="Demo wallet review with the USDC amount, Solana network, and Reject and Sign controls." caption="This walkthrough ends at the decision. No transaction was signed or sent." />
          <p>To use your own AI app, follow <Link href="/agents#setup">Oren’s agent setup</Link> and keep wallet review enabled for individual approvals. A trading grant is a separate choice that lets a connected agent execute eligible trades within limits you approve. The <Link href="/autonomous">autonomous strategy service</Link> is on the waitlist.</p>
          <p className="border-t border-valley-line pt-5"><Link href="/app/stocks/nvidia">View Nvidia on Oren</Link></p>
        </div>
      </div>
    </article>
  );
}
