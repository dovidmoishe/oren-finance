import Image from "next/image";

// A still life of the order reviewed in the guide. The adjacent text supplies its accessible description.
export function GuideCover() {
  return (
    <div aria-hidden="true" className="relative isolate grid aspect-[4/3] place-items-center overflow-hidden rounded-sm bg-valley-ground sm:aspect-[5/4]">
      <Image fill sizes="(min-width: 768px) 56vw, 100vw" src="/landing/valley-fork.webp" alt="" className="object-cover" />
      <div className="relative w-[68%] max-w-80 -rotate-3 border border-paper-900/10 bg-paper-50 px-5 py-5 text-left text-valley-ink shadow-[0_16px_32px_-10px_#3b354963] sm:px-7 sm:py-6">
        <div className="flex items-center justify-between border-b border-dashed border-valley-line pb-3">
          <span className="text-xs font-medium tracking-wide">Wallet review</span>
          <Image src="/landing/nvidia.png" width={28} height={28} alt="" className="rounded-full" />
        </div>
        <p className="mt-4 font-medium text-[clamp(1.35rem,2.4vw,2rem)] leading-none tracking-tight">Limit buy Nvidia</p>
        <dl className="mt-5 space-y-2 text-xs sm:text-sm">
          <div className="flex justify-between"><dt>You pay</dt><dd>100 USDC</dd></div>
          <div className="flex justify-between"><dt>Limit price</dt><dd>$125.61</dd></div>
        </dl>
        <div className="mt-4 border-t border-dashed border-valley-line pt-3 font-mono text-[10px] uppercase tracking-widest text-valley-muted">Solana · Demo order</div>
      </div>
    </div>
  );
}
