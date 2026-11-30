import Image from "next/image";
import { PostLayout, postMetadata, Table } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("sell-if-nvidia-crashes");
export const metadata = postMetadata(post);

const sections = [
  { id: "the-five-rules", label: "The five rules" },
  { id: "what-to-tell-an-agent-instead", label: "What to tell an agent instead" },
];

export default function SellIfNvidiaCrashes() {
  return (
    <PostLayout post={post} sections={sections}>
      <p>Say it to a friend and they nod. Say it to a trading agent and it has to guess how big a crash is, how much to sell and whether it’s ever allowed back in.</p>
      <p>We wrote five reasonable versions of that sentence and ran each one on the same month of Nvidia prices. These are our own readings, not a survey.</p>
      <p>The month had plenty to react to. Nvidia had set a <a href="https://www.atlasbig.com/companies/nvidia/stock-price">record close of $239.24 on 6 October</a>. By 20 November it closed at $125.53. The next session, after the board brought Jensen Huang back as CEO, it <a href="https://twelvedata.com/markets/543571/stock/nasdaq/nvda/historical-data">jumped to $165.05</a>.</p>
      <figure>
        <Image src="/blog/nvidia-sell-rules/chart.png" width={1200} height={1200} className="h-auto w-full rounded-xl border border-valley-line" sizes="(min-width: 1024px) 42rem, 100vw" alt="Line chart of Nvidia daily closes from 29 October to 27 November 2026, marking sales on 5, 9, 12 and 20 November and a buy back on 23 November." />
        <figcaption className="mt-2 text-sm leading-relaxed text-valley-muted">Daily closes from Twelve Data. The trade rules are ours.</figcaption>
      </figure>
      <h2 id="the-five-rules">The five rules</h2>
      <p>Each starts with $1,000 of Nvidia at the 29 October close and ends on 27 November.</p>
      <Table
        head={["Rule", "Sells", "Buys back", "Ends with"]}
        rows={[
          ["1. Sell everything after an 8% down day", "All on 5 Nov", "Never", "$849.95"],
          ["2. Sell half at 25% below the record, return above the sale price", "Half on 9 Nov", "Never triggered", "$770.29"],
          ["3. Sell everything at 30% below the record, return after a 10% bounce off the low", "All on 12 Nov", "23 Nov at $165.05", "$709.21"],
          ["4. Sell after a 10% down day, return after a 10% up day", "All on 20 Nov", "23 Nov at $165.05", "$535.69"],
          ["5. Sell a third at 20%, 30% and 40% below the record", "5, 12 and 20 Nov", "Never", "$738.43"],
          ["Do nothing", "", "", "$704.34"],
        ]}
      />
      <p>Same sentence, and the gap between the best and worst result is more than $300 on $1,000.</p>
      <p>Rule 4 is the painful one. It sold at the lowest close of the month, then bought back one session later at a price 31% higher. It sounds sensible when you say it out loud.</p>
      <p>Don’t crown rule 1 either. We tested one month, after we already knew what happened. The test uses closing prices and ignores fees, tax and slippage. A different month could easily reward doing nothing.</p>
      <h2 id="what-to-tell-an-agent-instead">What to tell an agent instead</h2>
      <p>Give it a number and a reference point, such as “30% below the highest close.” Say how much to sell. Say whether it checks during the day or at the close. Then say what brings you back, even if the answer is “nothing until I tell you.”</p>
      <p>If you can’t answer those, the agent can’t either.</p>
    </PostLayout>
  );
}
