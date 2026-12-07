import Link from "next/link";
import { PostLayout, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("jupiter-vs-titan-stock-swap");
export const metadata = postMetadata(post);

const sections = [
  { id: "how-oren-decides", label: "How Oren decides" },
  { id: "if-the-winning-quote-moves", label: "If the winning quote moves" },
  { id: "comparing-two-quotes-yourself", label: "Comparing two quotes yourself" },
];

export default function JupiterVsTitanStockSwap() {
  return (
    <PostLayout post={post} sections={sections}>
      <p>Put two swap quotes side by side and your eye goes to the bigger number. That number isn’t always the better deal.</p>
      <p>What matters is what’s left after the network fees needed to get the trade done. A route can quote a little more and still leave you with less.</p>
      <h2 id="how-oren-decides">How Oren decides</h2>
      <p>On eligible stock swaps you review in your wallet, Oren <Link href="/changelog/more-routes-one-simple-swap">requests quotes from Jupiter and Titan in parallel</Link>. Both routers can execute the swap. Oren compares what you’d receive after estimated network fees. Titan wins when it comes out ahead by more than 0.01%. Jupiter wins when it comes out ahead or the two quotes are nearly tied. If only one router returns a usable quote, Oren can use that route.</p>
      <p>You get one swap to review. For trades your agent signs directly in chat, Oren currently uses Jupiter.</p>
      <h2 id="if-the-winning-quote-moves">If the winning quote moves</h2>
      <p>Prices don’t wait for your thumb. A Titan route more than five seconds old gets re-quoted when the order is prepared. If a route is refreshed, or Oren falls back to the other one, the new route still has to meet the minimum you reviewed. If it can’t, you’re asked for a new quote.</p>
      <p>So the minimum is the number to read carefully. The headline figure is an estimate. The minimum is the line a replacement can’t go under.</p>
      <h2 id="comparing-two-quotes-yourself">Comparing two quotes yourself</h2>
      <p>Ask both for the same token, the same amount and the same direction, with the same slippage limit. Get them within seconds of each other and write down the times. Subtract the fees in the same unit. Then do it more than once, because the winner on one order at one moment tells you little about the next stock, size or hour.</p>
      <p>And if both come out nearly level, that’s a result too.</p>
    </PostLayout>
  );
}
