import Link from "next/link";
import { PostLayout, postMetadata } from "../post-layout";
import { getPost } from "../posts";

const post = getPost("send-tokenized-stock-solana");
export const metadata = postMetadata(post);

const sections = [
  { id: "the-10-worked-out", label: "The $10, worked out" },
  { id: "on-the-sender-s-side", label: "On the sender’s side" },
  { id: "the-wallet-that-has-never-held-it", label: "The wallet that has never held it" },
  { id: "before-you-hit-send", label: "Before you hit send" },
];

export default function SendTokenizedStockSolana() {
  return (
    <PostLayout post={post} sections={sections}>
      <p>If we send you “$10 of the S&P 500,” your wallet doesn’t receive ten dollars. It receives a quantity of one particular token, and what that quantity is worth keeps moving.</p>
      <h2 id="the-10-worked-out">The $10, worked out</h2>
      <p>Take SPYx at about $738.29 per stored token, the price in a quote we pulled on the evening of 29 November, New York time. Ten dollars is roughly 0.013545 tokens onchain.</p>
      <p>Your wallet should show a slightly bigger number, about 0.013646. That’s the stored amount times SPYx’s multiplier of 1.007474, which is how the issuer passes dividends through. Transfers <a href="https://docs.xstocks.fi/developers/multipliers">move the stored amount and wallets display the adjusted one</a>.</p>
      <p>This is a worked example, not a transfer we made.</p>
      <h2 id="on-the-sender-s-side">On the sender’s side</h2>
      <p>Oren <Link href="/changelog/transfer-stablecoins-and-stocks">added stock transfers</Link> on 3 November. Open Transfer from the account menu, choose the stock token and paste the recipient’s Solana address. Unlocked, supported stock tokens can go out in fractions, and Oren handles the xStocks share adjustment.</p>
      <p>The review screen shows the recipient, the quantity, the network fee and any cost for a receiving token account. Read all four before approving. If the transfer sits as pending, reopen it to check. A retry sends the same signed transaction again.</p>
      <h2 id="the-wallet-that-has-never-held-it">The wallet that has never held it</h2>
      <p>This is the detail worth knowing. On Solana, each token a wallet holds sits in its own small account. A fresh wallet has none for SPYx, so one has to be created, and creating it locks up a little SOL as a storage deposit.</p>
      <p>It isn’t a fee that disappears. The deposit comes back if the account is closed.</p>
      <p>It has also been getting cheaper. After two cuts in September, a <a href="https://docs.chainstack.com/docs/solana-rent-reduction-reclaim-excess-rent">standard token account needed about 0.00149 SOL</a>, down from about 0.00204. On 17 November, Anza’s chief executive said <a href="https://solanacompass.com/news/solanas-last-7x-rent-cut-is-next-as-anza-lays-out-its-2027-plans-at-breakpoint">a further, bigger drop was coming within two weeks</a>, so the figure may be lower by the time you read this. xStocks accounts can also differ in size from a standard one. Trust the number on your review screen over any number in a blog, this one included.</p>
      <h2 id="before-you-hit-send">Before you hit send</h2>
      <p>Check the address twice. Confirm the token is the exact one you meant, because the same company can have tokens from different issuers. Look at the account cost if the recipient is new. Afterwards, tell them to expect a token balance, not a dollar balance.</p>
    </PostLayout>
  );
}
