import { PostLayout, postMetadata, Table } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("tokenized-stock-split");
export const metadata = postMetadata(post);

const sections = [
  { id: "what-happened-in-order", label: "What happened, in order" },
  { id: "so-was-anyone-richer", label: "So was anyone richer?" },
  { id: "the-part-developers-can-get-wrong", label: "The part developers can get wrong" },
];

export default function TokenizedStockSplit() {
  return (
    <PostLayout post={post} sections={sections}>
      <p>No. If you held one NFLXx going into that weekend, you still held one token on Monday. What changed was the number your wallet multiplies it by.</p>
      <p>NFLXx is the xStocks version of Netflix. On Solana its <a href="https://solflare.com/prices/netflix-xstock/XsEH7wWfJJu2ZT3UCFeVfALnVA6CP5ur7Ee11KmzVpL">token address</a> is <code className="break-all font-mono text-sm">XsEH7wWfJJu2ZT3UCFeVfALnVA6CP5ur7Ee11KmzVpL</code>.</p>
      <h2 id="what-happened-in-order">What happened, in order</h2>
      <p>Netflix <a href="https://ir.netflix.net/investor-news-and-events/financial-releases/press-release-details/2025/Netflix-Announces-Ten-For-One-Stock-Split/default.aspx">announced the split</a> on 30 October 2025. Anyone holding shares on 10 November would receive nine more for each one after the close on 14 November. Split-adjusted trading began on Monday 17 November.</p>
      <p>On the token side, the issuer’s record shows the <a href="https://api.xstocks.fi/api/v2/public/assets/NFLXx/multiplier/history?network=Solana">multiplier moving from 1 to 10</a> at 23:55 UTC on Sunday 16 November.</p>
      <Table
        head={["One NFLXx holder", "Before", "After"]}
        rows={[
          ["Tokens stored onchain", "1", "1"],
          ["Multiplier", "1", "10"],
          ["Balance a wallet should show", "1", "10"],
          ["Netflix shares it stands for", "1", "10"],
        ]}
      />
      <h2 id="so-was-anyone-richer">So was anyone richer?</h2>
      <p>No. The price was cut up the same way the share was, from <a href="https://ts2.tech/en/netflix-stock-split-today-what-november-17-2025-means-for-nflx-investors/">about $1,112 to about $111</a> on a split-adjusted basis. Ten times as many shares, each worth roughly a tenth.</p>
      <h2 id="the-part-developers-can-get-wrong">The part developers can get wrong</h2>
      <p>xStocks on Solana use a Token-2022 feature called <a href="https://docs.xstocks.fi/developers/multipliers">Scaled UI Amount</a>. The chain stores the raw balance, and apps multiply it before showing it to you.</p>
      <p>The catch is that an upcoming multiplier is held in its own field, next to the time it takes effect. When that time passes, the old field doesn’t update itself. <a href="https://cleartracedata.com/research/tokenized-equity-multiplier">ClearTrace read the chain</a> on 30 September 2026, more than ten months after the split, and found the main NFLXx field still saying 1. The multiplier actually in force was 10.</p>
      <p>An app that reads only the first field would show a holder a tenth of their position.</p>
      <p>Watch the timing too. The issuer’s documentation describes activation at 00:30 UTC after the ex-date, while the Netflix record shows 23:55 UTC on the 16th. Use the timestamp attached to the change.</p>
      <p className="text-sm italic text-valley-muted">Sources for this account: Netflix’s announcement, the issuer’s multiplier history and ClearTrace’s onchain read.</p>
    </PostLayout>
  );
}
