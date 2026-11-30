import Link from "next/link";
import { PostLayout, postMetadata, Table } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("nvidia-390-billion-supply-commitments");
export const metadata = postMetadata(post);

const sections = [
  { id: "which-way-does-the-money-point", label: "Which way does the money point?" },
  { id: "who-did-more-than-repeat-it", label: "Who did more than repeat it?" },
  { id: "the-strongest-bear-case-we-found", label: "The strongest bear case we found" },
];

export default function Nvidia390BillionSupplyCommitments() {
  return (
    <PostLayout post={post} sections={sections}>
      <p>On 17 November, Nvidia reported that its supply commitments had gone from $279 billion to $390 billion in three months. Within days, writers and hosts were passing the number on, many of them as good news.</p>
      <p>We picked four bullish takes and followed each one back.</p>
      <Table
        head={["Who", "What they made of it", "Where the number leads"]}
        rows={[
          [<span key="0-0"><a href="https://finance.yahoo.com/technology/ai/articles/nvidia-nvda-ai-demand-visibility-210400433.html">TipRanks, via Yahoo Finance</a></span>, "Demand visibility into 2029", "Nvidia’s results; no filing named"],
          [<span key="1-0"><a href="https://finance.yahoo.com/video/nvidia-earnings-call-takeaways-and-3-things-explaining-the-stocks-market-moves-150945023.html">Brian Sozzi, Yahoo Finance video</a></span>, "A sign of strong demand", "None credited in the transcript"],
          [<span key="2-0"><a href="https://www.fool.com/investing/2026/11/19/nvidia-just-raised-its-supply-commitments-to-usd390-billion-mostly-for-memory-micron-is-the-memory-stock-i-d-buy/">Daniel Sparks, Motley Fool</a></span>, "A reason to like Micron, a memory maker", "Nvidia’s quarterly report"],
          [<span key="3-0"><a href="https://investorplace.com/market360/2026/11/nvidias-blowout-earnings-and-the-next-big-shift-in-ai/">Louis Navellier, InvestorPlace</a></span>, "Investment in future demand, with obligations attached", "Nvidia’s quarter; source of the figure not explained"],
        ]}
      />
      <p>The trail ends at the same desk. The number comes from Nvidia’s own <a href="https://www.sec.gov/Archives/edgar/data/0001045810/000104581026000088/q3fy27cfocommentary.htm">CFO commentary</a>. Four takes don’t make four confirmations.</p>
      <h2 id="which-way-does-the-money-point">Which way does the money point?</h2>
      <p>The filing says these are commitments Nvidia made with suppliers, mostly to secure memory for several years. TipRanks makes that distinction clearly: this isn’t a customer backlog.</p>
      <p>Sozzi’s transcript calls the figure “purchasing commitments for Nvidia infrastructure.” That can sound like customers promising to buy from Nvidia. The filing describes Nvidia promising to buy. It was a spoken segment, and transcripts can slip, but the difference matters.</p>
      <h2 id="who-did-more-than-repeat-it">Who did more than repeat it?</h2>
      <p><a href="https://nodiligence.substack.com/p/day-62-nvidia-is-now-paying-its-suppliers">No Diligence</a> compared the new filing with the July one. Supply due in fiscal 2028 rose from $87 billion to $203 billion. That $116 billion jump is bigger than the whole $111 billion increase, because other years fell on a net basis. The writer also notes that agreements may be cancelable or adjustable before firm orders are placed.</p>
      <p>That’s original work, and it deserves the credit.</p>
      <h2 id="the-strongest-bear-case-we-found">The strongest bear case we found</h2>
      <p><a href="https://carryingvalue.substack.com/p/nvidias-quarter-a-first-read-while">Carrying Value</a> reads the same $203 billion as Nvidia having bought nearly all the supply its growth plan needs. If sales arrive, fine. If they don’t, it’s left holding parts.</p>
      <p>The author’s own estimate is $34 billion to $40 billion of excess supply at 40% growth, and $58 billion to $63 billion at 20%. That work starts from a 70% growth plan. TipRanks reports management has since raised its outlook to 75%.</p>
      <p>Nvidia’s fuller quarterly report was still pending in late November. It’s due by 4 December and should be the next thing anyone checks.</p>
      <p className="text-sm italic text-valley-muted">We found these through web search, so this isn’t a count of every bull, and none came from X. <Link href="/changelog/drip-on-oren">Drip on Oren</Link> links public views to their sources if you want to run the trail yourself.</p>
    </PostLayout>
  );
}
