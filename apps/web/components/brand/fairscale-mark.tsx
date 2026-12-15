import Image from "next/image";

// Official mark from https://fairscale.xyz/branding/FairScale-Icon-White.svg
export function FairScaleMark({ large = false }: { large?: boolean }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center bg-neutral-900 ring-1 ring-black/5 dark:ring-white/20 ${large ? "size-9 rounded-xl" : "size-6 rounded-full"}`}>
      <Image src="/brand/fairscale.svg" alt="" width={14} height={20} className={large ? "h-5 w-auto" : "h-3.5 w-auto"} unoptimized />
    </span>
  );
}
