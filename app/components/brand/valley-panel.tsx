import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/utils";
import { OrenLogo, type OrenLogoState } from "./oren-logo";

/**
 * A first-impression panel for signed-out, empty and not-found screens: a strip of the valley
 * painting, the mascot, one line and one action. Use it where a screen has nothing else to show.
 */
export function ValleyPanel({
  title,
  description,
  action,
  className,
  painting = "/landing/login-valley.webp",
  mascot = "idle",
  headingLevel = 2,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  painting?: string;
  mascot?: OrenLogoState;
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section className={cn("relative isolate overflow-hidden rounded-[24px] border border-border bg-panel text-center", className)}>
      <div aria-hidden className="relative h-[168px] overflow-hidden sm:h-[196px]">
        <Image alt="" className="object-cover object-[center_62%]" fill sizes="(max-width: 1024px) 100vw, 900px" src={painting} />
        <span className="absolute inset-x-0 bottom-0 h-[70%] bg-linear-to-b from-transparent to-panel" />
      </div>
      <div className="relative -mt-[46px] flex flex-col items-center px-6 pb-9 sm:px-10">
        <span className="grid size-[64px] place-items-center rounded-full bg-panel shadow-[0_10px_26px_-14px_rgb(18_15_11/0.45)]">
          <OrenLogo interactive size={44} state={mascot} />
        </span>
        <Heading className="mt-4 text-balance text-2xl font-medium tracking-[-0.03em]">{title}</Heading>
        {description ? <p className="mt-2 max-w-md text-pretty text-sm leading-6 text-muted">{description}</p> : null}
        {action ? <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{action}</div> : null}
      </div>
    </section>
  );
}
