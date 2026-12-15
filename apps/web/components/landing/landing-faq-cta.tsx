"use client";

import Image from "next/image";
import closingValley from "@/public/landing/login-valley.webp";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Plus } from "lucide-react";
import { useId, useState } from "react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ButtonLink } from "@/components/ui";
import { LANDING_FAQ as questions } from "./landing-faq-data";

/** The lakeside painting (1672 x 941). The mascot stands on the cliff beside the pine. */
const PAINTING = { width: 1672, height: 941, agent: { x: 1243, y: 507 } } as const;

export function LandingFaqCta() {
  const id = useId();
  const [open, setOpen] = useState<number | null>(null);

  return <div>
    <section className="mx-auto grid max-w-[1280px] scroll-mt-[110px] grid-cols-[.8fr_1.4fr] gap-[80px] px-[48px] py-[110px] at-most-1023:gap-[44px] at-most-1023:px-[32px] at-most-1023:py-[80px] at-most-700:block at-most-700:px-[20px] at-most-700:py-[65px]" id="faq" aria-labelledby="faq-heading">
      <div className="sticky top-[120px] self-start at-most-700:static at-most-700:mb-[26px]">
        <h2 id="faq-heading" className="text-[clamp(2rem,3.4vw,3.1rem)] font-medium leading-[1.02] tracking-[-.05em] text-valley-ink at-most-767:text-[28px]" data-motion="heading">Questions</h2>
      </div>

      <div className="grid min-w-0 border-t border-valley-line" data-motion="stagger">
        {questions.map((item, index) => {
          const expanded = open === index;
          const questionId = `${id}-question-${index}`;
          const answerId = `${id}-answer-${index}`;
          return <div key={item.question} className="accordion border-b border-valley-line" data-open={expanded}>
            <h3>
              <button type="button" id={questionId} className="group/question flex w-full cursor-pointer items-center gap-[18px] px-[2px] py-[22px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) at-most-700:gap-[13px] at-most-700:py-[18px]" aria-expanded={expanded} aria-controls={answerId} onClick={() => setOpen((current) => (current === index ? null : index))}>
                <span className="flex-1 text-[18px] font-normal leading-[1.45] tracking-[-.025em] text-paper-700 transition-colors group-hover/question:text-valley-ink group-aria-expanded/question:text-valley-ink at-most-700:text-[16px]">{item.question}</span>
                <span aria-hidden className="grid size-[28px] shrink-0 place-items-center text-paper-500 transition-[transform,color] duration-300 group-hover/question:text-valley-ink group-aria-expanded/question:rotate-45 group-aria-expanded/question:text-valley-ink motion-reduce:transition-none"><Plus size={18} strokeWidth={1.25} /></span>
              </button>
            </h3>
            <div id={answerId} className="accordion-panel" role="region" aria-labelledby={questionId} aria-hidden={!expanded} inert={!expanded}>
              <div className="accordion-content"><p className="max-w-[560px] text-pretty pb-[26px] pl-[2px] pr-[56px] text-[15px] leading-[1.75] text-valley-muted at-most-700:pb-[20px] at-most-700:pr-[20px] at-most-700:text-[14px]">{item.answer}</p></div>
            </div>
          </div>;
        })}
      </div>
    </section>

    <section className="mx-auto max-w-[1280px] scroll-mt-[96px] px-[48px] pb-[96px] at-most-1023:px-[32px] at-most-700:px-[20px] at-most-700:pb-[56px]" id="get-started" aria-labelledby="closing-heading">
      <div className="closing relative isolate overflow-hidden rounded-[28px] bg-[#f6e3d3] at-most-700:rounded-[22px]" data-motion="frame">
        <div aria-hidden data-motion-art className="closing-scene closing-art absolute left-0 top-0 -z-2 aspect-[1672/941] w-full">
          <Image alt="" className="object-cover" fill placeholder="blur" sizes="(max-width: 700px) 240vw, 1184px" src={closingValley} />
        </div>
        <span aria-hidden className="closing-veil pointer-events-none absolute inset-0 -z-1" />
        <div aria-hidden data-motion-art className="closing-scene pointer-events-none absolute left-0 top-0 aspect-[1672/941] w-full">
          <div className="closing-agent pointer-events-auto absolute" style={{ left: `${(PAINTING.agent.x / PAINTING.width) * 100}%`, top: `${(PAINTING.agent.y / PAINTING.height) * 100}%` }}>
            <span className="absolute bottom-[4px] left-1/2 h-[10px] w-[56px] -translate-x-1/2 rounded-[50%] bg-[#3a2f1c] opacity-25 blur-[5px] at-most-700:w-[40px]" />
            <OrenLogo size={72} interactive attentionTargetId="closing-launch-cta" className="size-[72px]! at-most-700:size-[50px]!" />
          </div>
        </div>
        <div className="relative flex min-h-[540px] max-w-[560px] flex-col justify-center px-[60px] py-[60px] at-most-1023:min-h-[460px] at-most-1023:px-[40px] at-most-700:min-h-[600px] at-most-700:justify-start at-most-700:px-[26px] at-most-700:py-[34px]">
          <h2 id="closing-heading" data-motion="heading" className="text-[clamp(2.6rem,5.4vw,4.5rem)] font-medium leading-[.98] tracking-[-.055em] text-valley-ink">Start with<br />a question.</h2>
          <div className="mt-[28px] flex flex-wrap items-center gap-[22px] at-most-700:mt-[22px] at-most-700:gap-[16px]">
            <ButtonLink href="/app" id="closing-launch-cta" variant="primary" size="xl">Launch Oren <ArrowRight aria-hidden size={16} strokeWidth={1.5} /></ButtonLink>
            <Link href="/agents" className="inline-flex min-h-[44px] items-center gap-[7px] text-[13px] font-medium text-paper-800 underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)">Connect an agent <ArrowUpRight aria-hidden size={15} strokeWidth={1.5} /></Link>
          </div>
        </div>
      </div>
    </section>
  </div>;
}
