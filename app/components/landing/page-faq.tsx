import { Plus } from "lucide-react";
import { JsonLd } from "@/components/seo/json-ld";
import { faqJsonLd } from "@/lib/seo";

/** Questions and answers in the landing FAQ style, built on native <details> so it works without JavaScript. */
export function PageFaq({ id, title, questions }: { id: string; title: string; questions: { question: string; answer: string }[] }) {
  return <section aria-labelledby={`${id}-heading`} className="grid scroll-mt-[96px] grid-cols-[.8fr_1.4fr] gap-[80px] border-t border-valley-line py-[72px] at-most-1023:gap-[44px] at-most-767:grid-cols-1 at-most-767:gap-[24px] at-most-767:py-[48px]" id={id}>
    <div>
      <h2 className="text-balance text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.08] tracking-[-.05em]" id={`${id}-heading`}>{title}</h2>
    </div>
    <div className="grid min-w-0 gap-[8px]">
      {questions.map((item, index) => <details className="group rounded-[20px] transition-[background-color,box-shadow] duration-300 open:bg-white open:shadow-ring hover:bg-white/60" key={item.question} name={`${id}-faq`} open={index === 0}>
        <summary className="flex cursor-pointer list-none items-center gap-[18px] rounded-[20px] px-[22px] py-[20px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus at-most-767:gap-[13px] at-most-767:px-[16px] at-most-767:py-[17px] [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="w-[20px] shrink-0 font-mono text-[11px] text-paper-400 transition-colors group-open:text-brand-text">{String(index + 1).padStart(2, "0")}</span>
          <span className="flex-1 text-[16px] leading-[1.45] tracking-[-.02em] text-paper-800 group-open:text-valley-ink at-most-767:text-[15px]">{item.question}</span>
          <span aria-hidden className="grid size-[28px] shrink-0 place-items-center rounded-full text-valley-muted transition-[transform,background-color,color] duration-300 group-open:rotate-45 group-open:bg-valley-ink group-open:text-white motion-reduce:transition-none"><Plus size={15} strokeWidth={1.8} /></span>
        </summary>
        <p className="max-w-[560px] text-pretty pb-[24px] pl-[60px] pr-[56px] text-[14px] leading-[1.75] text-valley-muted at-most-767:pb-[20px] at-most-767:pl-[49px] at-most-767:pr-[20px] at-most-767:text-[13.5px]">{item.answer}</p>
      </details>)}
    </div>
    <JsonLd data={faqJsonLd(questions)} />
  </section>;
}
