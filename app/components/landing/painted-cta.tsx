import Image from "next/image";
import type { ReactNode } from "react";

/** The closing band: a painting with a warm veil on the left so the headline sits on quiet mist. */
export function PaintedCta({ id, painting, position = "center", title, body, children }: {
  id: string;
  painting: string;
  position?: string;
  title: ReactNode;
  body: ReactNode;
  children: ReactNode;
}) {
  return <section aria-labelledby={`${id}-heading`} className="mb-[96px] mt-[24px] at-most-767:mb-[64px]">
    <div className="relative isolate overflow-hidden rounded-[28px] bg-valley-sky at-most-767:rounded-[22px]">
      <Image alt="" className="-z-2 object-cover" fill sizes="(max-width: 1280px) 100vw, 1184px" src={painting} style={{ objectPosition: position }} />
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-1 bg-linear-to-r from-valley-mist/95 via-valley-mist/70 to-transparent at-most-767:bg-linear-to-b at-most-767:via-valley-mist/80" />
      <div className="flex min-h-[420px] max-w-[540px] flex-col justify-center px-[60px] py-[56px] at-most-1023:px-[40px] at-most-767:min-h-[480px] at-most-767:justify-start at-most-767:px-[26px] at-most-767:py-[34px]">
        <h2 className="text-balance text-[clamp(2.4rem,4.8vw,4rem)] font-medium leading-[.98] tracking-[-.055em] text-valley-ink" id={`${id}-heading`}>{title}</h2>
        <p className="mt-[20px] max-w-[340px] text-pretty text-[15px] leading-[1.65] text-paper-700 at-most-767:text-[14px]">{body}</p>
        <div className="mt-[28px] flex flex-wrap items-center gap-[22px]">{children}</div>
      </div>
    </div>
  </section>;
}
