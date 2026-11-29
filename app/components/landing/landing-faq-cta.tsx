"use client";

import Image from "next/image";
import closingValley from "@/public/landing/login-valley.webp";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Plus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ButtonLink } from "@/components/ui";
import { useLandingReveal } from "./use-landing-reveal";
import { LANDING_FAQ as questions } from "./landing-faq-data";

/** The lakeside painting (1672 x 941). The mascot stands on the cliff beside the pine. */
const PAINTING = { width: 1672, height: 941, agent: { x: 1243, y: 507 } } as const;

export function LandingFaqCta() {
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState<number | null>(0);
  useLandingReveal(root);

  return <div ref={root} className="reveal-group">
    <section className="mx-auto grid max-w-[1280px] scroll-mt-[110px] grid-cols-[.8fr_1.4fr] gap-[80px] px-[48px] pb-[110px] at-most-1023:gap-[44px] at-most-1023:px-[32px] at-most-1023:pb-[80px] at-most-700:block at-most-700:px-[20px] at-most-700:pb-[65px]" id="faq" aria-labelledby="faq-heading">
      <div className="sticky top-[120px] self-start at-most-700:static at-most-700:mb-[26px]">
        <p className="mb-[16px] font-mono text-[10px] uppercase tracking-[.1em] text-paper-500 at-most-700:mb-[13px] at-most-700:text-[9px]">Questions</p>
        <h2 id="faq-heading" className="reveal-focus text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em] text-valley-ink" data-reveal="ready">A few things<br className="at-most-700:hidden" /> to know.<br /><span className="text-paper-500">Before your first trade.</span></h2>
        <Link aria-label="Something else? Ask Oren" href="/app" className="faq-ask reveal-rise group/ask mt-[32px] block max-w-[340px] rounded-[22px] bg-white p-[14px] transition-shadow duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus) at-most-700:mt-[22px] at-most-700:max-w-none" data-reveal="ready">
          <span aria-hidden className="flex items-start gap-[10px]">
            <span className="grid size-[32px] shrink-0 place-items-center rounded-full bg-brand-soft"><OrenLogo className="size-[24px]!" size={24} /></span>
            <span className="rounded-[16px] rounded-tl-[6px] bg-paper-100 px-[12px] py-[8px] text-[13.5px] leading-[1.45] text-paper-800">Something else on your mind? Ask me about any stock.</span>
          </span>
          <span aria-hidden className="mt-[12px] flex items-center gap-[10px] rounded-full py-[5px] pl-[14px] pr-[5px] text-[13px] text-paper-400 shadow-ring transition-shadow duration-300 group-hover/ask:shadow-[0_0_0_1px_var(--brand-line),0_0_0_4px_var(--brand-soft)]">
            <span className="flex-1">Ask Oren</span>
            <span className="grid size-[30px] place-items-center rounded-full bg-valley-ink text-white transition-transform duration-300 group-hover/ask:-translate-y-px"><ArrowUpRight size={15} strokeWidth={1.8} /></span>
          </span>
        </Link>
      </div>

      <div className="reveal-rise grid min-w-0 gap-[8px]" data-reveal="ready">
        {questions.map((item, index) => {
          const expanded = open === index;
          const questionId = `${id}-question-${index}`;
          const answerId = `${id}-answer-${index}`;
          return <div key={item.question} className="accordion faq-item rounded-[20px] transition-[background-color,box-shadow] duration-300" data-open={expanded}>
            <h3>
              <button type="button" id={questionId} className="group/question flex w-full cursor-pointer items-center gap-[18px] rounded-[20px] px-[22px] py-[20px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) at-most-700:gap-[13px] at-most-700:px-[16px] at-most-700:py-[17px]" aria-expanded={expanded} aria-controls={answerId} onClick={() => setOpen((current) => (current === index ? null : index))}>
                <span aria-hidden className="w-[20px] shrink-0 font-mono text-[11px] text-paper-400 transition-colors group-aria-expanded/question:text-brand-text">{String(index + 1).padStart(2, "0")}</span>
                <span className="flex-1 text-[16px] font-normal leading-[1.45] tracking-[-.02em] text-paper-800 transition-colors group-hover/question:text-valley-ink group-aria-expanded/question:text-valley-ink at-most-700:text-[15px]">{item.question}</span>
                <span aria-hidden className="faq-plus grid size-[28px] shrink-0 place-items-center rounded-full text-valley-muted transition-[transform,background-color,color] duration-300 group-aria-expanded/question:rotate-45 group-aria-expanded/question:bg-valley-ink group-aria-expanded/question:text-white motion-reduce:transition-none"><Plus size={15} strokeWidth={1.8} /></span>
              </button>
            </h3>
            <div id={answerId} className="accordion-panel" role="region" aria-labelledby={questionId} aria-hidden={!expanded} inert={!expanded}>
              <div className="accordion-content"><p className="max-w-[560px] text-pretty pb-[24px] pl-[60px] pr-[56px] text-[14px] leading-[1.75] text-valley-muted at-most-700:pb-[20px] at-most-700:pl-[49px] at-most-700:pr-[20px] at-most-700:text-[13.5px]">{item.answer}</p></div>
            </div>
          </div>;
        })}
      </div>
    </section>

    <section className="mx-auto max-w-[1280px] scroll-mt-[96px] px-[48px] at-most-1023:px-[32px] at-most-700:px-[20px]" id="get-started" aria-labelledby="closing-heading">
      <div className="closing reveal-surface relative isolate overflow-hidden rounded-[28px] bg-[#f6e3d3] at-most-700:rounded-[22px]" data-reveal="ready">
        <div aria-hidden className="closing-scene closing-art absolute left-0 top-0 -z-2 aspect-[1672/941] w-full">
          <Image alt="" className="object-cover" fill placeholder="blur" sizes="(max-width: 700px) 240vw, 1184px" src={closingValley} />
        </div>
        <span aria-hidden className="closing-veil pointer-events-none absolute inset-0 -z-1" />
        <div aria-hidden className="closing-scene pointer-events-none absolute left-0 top-0 aspect-[1672/941] w-full">
          <div className="closing-agent pointer-events-auto absolute" style={{ left: `${(PAINTING.agent.x / PAINTING.width) * 100}%`, top: `${(PAINTING.agent.y / PAINTING.height) * 100}%` }}>
            <span className="absolute bottom-[4px] left-1/2 h-[10px] w-[56px] -translate-x-1/2 rounded-[50%] bg-[#3a2f1c] opacity-25 blur-[5px] at-most-700:w-[40px]" />
            <OrenLogo size={72} interactive attentionTargetId="closing-launch-cta" className="size-[72px]! at-most-700:size-[50px]!" />
          </div>
        </div>
        <div className="relative flex min-h-[540px] max-w-[560px] flex-col justify-center px-[60px] py-[60px] at-most-1023:min-h-[460px] at-most-1023:px-[40px] at-most-700:min-h-[600px] at-most-700:justify-start at-most-700:px-[26px] at-most-700:py-[34px]">
          <h2 id="closing-heading" className="reveal-focus text-[clamp(2.6rem,5.4vw,4.5rem)] font-medium leading-[.98] tracking-[-.055em] text-valley-ink" data-reveal="ready">Start with<br />a question.</h2>
          <p className="mt-[22px] max-w-[330px] text-pretty text-[15px] leading-[1.65] text-paper-700 at-most-700:mt-[16px] at-most-700:max-w-[280px] at-most-700:text-[14px]">Open Oren to research a stock, or connect the agent you already use.</p>
          <div className="mt-[28px] flex flex-wrap items-center gap-[22px] at-most-700:mt-[22px] at-most-700:gap-[16px]">
            <ButtonLink href="/app" id="closing-launch-cta" variant="primary" size="xl">Launch Oren <ArrowRight aria-hidden size={16} strokeWidth={1.5} /></ButtonLink>
            <Link href="/agents" className="inline-flex min-h-[44px] items-center gap-[7px] text-[13px] font-medium text-paper-800 underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)">Connect an agent <ArrowUpRight aria-hidden size={15} strokeWidth={1.6} /></Link>
          </div>
        </div>
      </div>
    </section>
  </div>;
}
