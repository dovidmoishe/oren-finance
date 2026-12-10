import { Fragment, type ReactNode } from "react";
import { LandingFooter } from "@/components/landing/landing-footer";
import { SiteNav } from "@/components/landing/site-nav";

/** A paragraph, or a bulleted list when it is an array. */
export type LegalBlock = string | readonly string[];

export type LegalSection = { id: string; title: string; blocks: readonly LegalBlock[] };

/** Facts the repo does not hold yet, written like [COMPANY LEGAL NAME]. */
const PLACEHOLDER = /(\[[A-Z][A-Z0-9 ,/'-]*\])/g;

/** Renders text with every placeholder highlighted, so an unfilled fact is easy to spot. */
export function withPlaceholders(text: string): ReactNode {
  return text.split(PLACEHOLDER).map((part, index) => index % 2 === 1
    ? <mark className="rounded-[3px] bg-lilac-100 px-[3px] font-mono text-[.9em] text-valley-ink" key={index}>{part}</mark>
    : <Fragment key={index}>{part}</Fragment>);
}

const eyebrow = "font-mono text-[10.5px] uppercase tracking-[.1em] text-paper-500";

export function LegalDocument({ title, intro, updated, sections, children }: {
  title: string;
  intro: string;
  updated: string;
  sections: readonly LegalSection[];
  /** Extra content shown after the sections, such as a control the text refers to. */
  children?: ReactNode;
}) {
  return <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-valley-ink" id="top">
    <SiteNav />

    <main className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[16px]">
      <header className="max-w-[760px] pb-[40px] pt-[30px] at-most-767:px-[4px] at-most-767:pt-[22px]">
        <p className={`${eyebrow} mb-[16px]`}>Legal</p>
        <h1 className="text-[clamp(2.5rem,4.6vw,4.25rem)] font-medium leading-[.98] tracking-[-.06em] text-balance" id="legal-heading">{title}</h1>
        <p className="mt-[20px] text-pretty text-[15px] leading-[1.65] text-[#6c6962]">{withPlaceholders(intro)}</p>
        <p className="mt-[14px] text-[13.5px] text-valley-muted">Last updated: <time>{updated}</time></p>
      </header>

      <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-x-[64px] pb-[100px] at-most-1023:grid-cols-1 at-most-767:pb-[64px]">
        <nav aria-label="Sections" className="at-most-1023:mb-[32px]">
          <ol className="sticky top-[96px] grid gap-[2px] at-most-1023:static">
            {sections.map((section, index) => <li key={section.id}>
              <a className="group flex min-h-[32px] items-center gap-[12px] text-[13.5px] text-valley-muted transition-colors hover:text-valley-ink focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href={`#${section.id}`}>
                <span className="font-mono text-[10.5px] text-paper-400 group-hover:text-brand">{String(index + 1).padStart(2, "0")}</span>{section.title}
              </a>
            </li>)}
          </ol>
        </nav>

        <article aria-labelledby="legal-heading" className="max-w-[720px]">
          {sections.map((section, index) => <section aria-labelledby={`${section.id}-heading`} className="scroll-mt-[96px] border-t border-valley-line py-[32px] first:border-t-0 first:pt-0" id={section.id} key={section.id}>
            <h2 className="flex items-baseline gap-[12px] text-[clamp(1.25rem,2vw,1.5rem)] font-medium tracking-[-.03em]" id={`${section.id}-heading`}>
              <span className="font-mono text-[11px] font-normal text-paper-400">{String(index + 1).padStart(2, "0")}</span>{section.title}
            </h2>
            <div className="mt-[14px] grid gap-[12px] text-pretty text-[15px] leading-[1.7] text-paper-700">
              {section.blocks.map((block, blockIndex) => typeof block === "string"
                ? <p key={blockIndex}>{withPlaceholders(block)}</p>
                : <ul className="grid list-disc gap-[6px] pl-[20px] marker:text-paper-400" key={blockIndex}>
                  {block.map((item) => <li key={item}>{withPlaceholders(item)}</li>)}
                </ul>)}
            </div>
          </section>)}
          {children}
        </article>
      </div>
    </main>
    <LandingFooter />
  </div>;
}
