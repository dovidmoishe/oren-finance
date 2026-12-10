import Image from "next/image";
import { cn } from "@/components/ui/utils";
import { kindWords, personaCopy, shortName } from "@/lib/wrapped";
import type { Wrapped } from "@/types/wrapped";
import { StockLogo } from "./story-parts";

/**
 * The Wrapped share card: a grainy gradient, a big circle (their X picture, or their
 * number one) and the kind of trader they are. `lib/wrapped-art.tsx` draws the same card
 * for X, downloads and the video; keep the two in step.
 */
export function WrappedCard({ wrapped, className }: { wrapped: Wrapped; className?: string }) {
  const { stats } = wrapped;
  const persona = personaCopy(stats);
  const words = kindWords(stats.kind);
  const top = stats.topStocks[0];
  const cells: Array<[string, string]> = [
    ["Trades", stats.trades.toLocaleString("en-US")],
    wrapped.ranks?.tradesTopPct != null ? ["Rank", `Top ${wrapped.ranks.tradesTopPct}%`] : [words.label, String(stats.stocks)],
    ...(top ? [["Number one", top.ticker] as [string, string]] : []),
  ];
  return (
    <article
      aria-label={`${shortName(wrapped)}'s Oren Wrapped ${stats.year} in ${words.market}: ${persona.title}`}
      className={cn("@container relative isolate aspect-[4/5] w-full overflow-hidden rounded-[26px] bg-[#0c0a12] font-wrapped text-white shadow-[0_0_0_1px_rgb(255_255_255/.1),0_40px_100px_-40px_rgb(0_0_0/.9)]", className)}
    >
      <Image alt="" aria-hidden className="-z-1 object-cover object-top" fill sizes="(max-width: 767px) 90vw, 440px" src={stats.kind === "crypto" ? "/wrapped/grain/grain-teal.jpg" : "/wrapped/grain/grain-dusk.jpg"} />
      <div className="flex h-full flex-col p-[7cqw]">
        <header className="flex items-center justify-between text-[3.2cqw] font-semibold">
          <span className="flex items-center gap-[1.8cqw]">
            <Image alt="" className="size-[5.4cqw]" height={22} src="/oren-mark.svg" unoptimized width={22} />
            {stats.year} Wrapped
          </span>
          <span className="font-medium text-white/70">
            {words.label}
            {wrapped.number > 0 ? ` · No. ${String(wrapped.number).padStart(4, "0")}` : ""}
          </span>
        </header>
        <div className="mt-[9cqw] flex items-center gap-[4cqw]">
          {wrapped.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- X profile pictures come from pbs.twimg.com.
            <img alt="" className="size-[34cqw] rounded-full object-cover shadow-[0_0_0_1.4cqw_rgb(255_255_255/.22)]" src={wrapped.avatarUrl} />
          ) : top ? (
            <StockLogo className="!size-[34cqw] shadow-[0_0_0_1.4cqw_rgb(255_255_255/.22),0_10cqw_20cqw_rgb(0_0_0/.45)]" size={150} stock={top} />
          ) : null}
          <span className="text-[4cqw] text-white/70">
            <span className="block text-[4.6cqw] font-semibold text-white">{shortName(wrapped)}</span>
            {wrapped.walletShort}
          </span>
        </div>
        <div className="mt-auto">
          <p className="text-[3cqw] font-semibold uppercase tracking-[.13em] text-white/70">Trader type</p>
          <p className="mt-[1.6cqw] text-[11cqw] font-bold leading-[.95] tracking-[-.045em]">{persona.title}</p>
          <dl className="mt-[5cqw] flex gap-[7cqw] border-t-2 border-white/55 pt-[4cqw]">
            {cells.map(([label, value]) => (
              <div key={label}>
                <dt className="text-[2.6cqw] font-semibold uppercase tracking-[.12em] text-white/70">{label}</dt>
                <dd className="mt-[1cqw] text-[6.4cqw] font-bold tracking-[-.03em]">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </article>
  );
}
