import { PostLayout, postMetadata, Table } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("buy-sp500-on-weekend");
export const metadata = postMetadata(post);

const sections = [
  { id: "was-there-a-weekend-markup", label: "Was there a weekend markup?" },
  { id: "what-about-monday", label: "What about Monday?" },
  { id: "if-you-try-it", label: "If you try it" },
];

export default function BuySp500OnWeekend() {
  return (
    <PostLayout post={post} sections={sections}>
      <p>It was Sunday night in New York. The stock market had been shut since Friday afternoon, and we wanted to know if anyone would still sell $100 of the S&P 500.</p>
      <p>Someone would. At 8:51pm on 29 November, we asked Oren for a quote on SPYx, a Solana token that tracks the SPY fund. Going by the minimum on offer, $100 would get about 0.1354 SPYx.</p>
      <p>Fourteen seconds later we asked the opposite question. What would selling that amount straight back return? $99.98.</p>
      <Table
        head={["Time in New York", "What we asked", "Quote", "Worst case allowed"]}
        rows={[
          ["8:51:42pm", "Buy with $100", "0.13541569 SPYx (estimated)", "0.13473861 SPYx"],
          ["8:51:56pm", "Sell 0.13541569 SPYx", "$99.98", "$99.48"],
          ["8:51:55pm", "Sell 0.13473861 SPYx", "$99.48", "$98.98"],
        ]}
      />
      <p>These are quotes, not trades, and nothing was signed. Our agent had permission to sign in chat at the time, and Oren doesn’t add its platform fee to those trades. Oren returned the minimum for the buy but not the expected amount, so we worked that out from the 0.5% slippage limit. Network fees aren’t included. Had both sides filled at their worst allowed price, $98.98 would have been left.</p>
      <h2 id="was-there-a-weekend-markup">Was there a weekend markup?</h2>
      <p>Our first answer was yes. $100 for 0.1354 tokens is about $738 each, and SPY <a href="https://stockanalysis.com/etf/spy/history/">closed on Friday at $728.32</a>. That looks like 1.4% extra.</p>
      <p>That answer was wrong. One SPYx is no longer exactly one SPY share. xStocks adds dividends back in by raising a <a href="https://docs.xstocks.fi/developers/multipliers">multiplier</a>, and the one for SPYx <a href="https://api.xstocks.fi/api/v2/public/assets/SPYx/multiplier?network=Solana">is 1.007474</a>. So the $100 stood for 0.13643 shares, or $732.99 a share.</p>
      <p>That’s 0.64% above Friday’s close, which came early at 1pm. Against the later after-hours price of $731.30, the gap shrinks to 0.23%.</p>
      <h2 id="what-about-monday">What about Monday?</h2>
      <p>We ran it again on 30 November, about 12 minutes after the opening bell. The quote to buy and sell straight back was about $1 worse.</p>
      <Table
        head={["Time in New York", "What we asked", "Quote", "Worst case allowed"]}
        rows={[
          ["9:42:32am", "Buy with $100", "0.13501674 SPYx (estimated)", "0.13434166 SPYx"],
          ["9:42:43am", "Sell 0.13501674 SPYx", "$98.98", "$98.48"],
          ["9:42:42am", "Sell 0.13434165 SPYx", "$98.48", "$97.99"],
        ]}
      />
      <p>Selling straight back would have returned $98.98, which is $1.02 short. A second set a minute later returned $99.00. These are quotes too: nothing was signed and network fees aren’t included.</p>
      <p>Don’t read that as “the weekend was cheaper.” The two runs weren’t alike. On Monday our agent no longer had permission to sign in chat, so Oren prepared each trade for review in the browser.</p>
      <p>In <a href="https://github.com/dovidmoishe/oren-finance/blob/master/infra/platform-fee.md">Oren’s published code</a>, swaps reviewed in the browser can carry a platform fee, while trades an agent signs in chat don’t. They can also be routed differently. A 0.5% fee on each side would cost about $1 on this round trip, close to what we saw. The quotes didn’t itemize a fee, so look for the Oren fee on your review screen.</p>
      <p>Halfway between Monday’s buy and sell prices was about $731.40 a share. At 9:35, <a href="https://businessupturn.com/usa/money/us-markets/us-stocks-rise-at-monday-open-as-nasdaq-leads-gains-2/">the S&P 500 index had opened 0.52% higher</a> at 7,335.55, which would put SPY near $732 if it moved in step. That’s a rough estimate from seven minutes earlier.</p>
      <h2 id="if-you-try-it">If you try it</h2>
      <p>Ask for the sell quote before you buy. Read the minimum as well as the headline number. Check whether a platform fee applies to the way you’re signing. Apply the multiplier before you compare a token with a share. And don’t assume next Sunday will look like this one, because one quote only tells you about one moment.</p>
      <p>SPYx also isn’t the same thing as owning SPY. Check the issuer’s terms to see what you’re actually holding.</p>
    </PostLayout>
  );
}
