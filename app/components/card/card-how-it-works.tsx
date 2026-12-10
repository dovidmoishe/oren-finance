"use client";

import { useT, type MessageKey } from "@/i18n/i18n";

const STEPS: { title: MessageKey; copy: MessageKey }[] = [
  { title: "card.how.typeTitle", copy: "card.how.type" },
  { title: "card.how.readTitle", copy: "card.how.read" },
  { title: "card.how.shareTitle", copy: "card.how.share" },
];

const QUESTIONS: { question: MessageKey; answer: MessageKey }[] = [
  { question: "card.faq.adviceQuestion", answer: "card.faq.adviceAnswer" },
  { question: "card.faq.readQuestion", answer: "card.faq.readAnswer" },
  { question: "card.faq.anyAccountQuestion", answer: "card.faq.anyAccountAnswer" },
  { question: "card.faq.noCardQuestion", answer: "card.faq.noCardAnswer" },
];

/** The /card page's "How it works" steps and questions, in the visitor's language. */
export function CardHowItWorks() {
  const t = useT();
  return (
    <>
      <section aria-labelledby="card-how" className="mx-auto max-w-[1280px] px-[48px] pb-[90px] pt-[88px] at-most-1023:px-[32px] at-most-767:px-[20px] at-most-767:pb-[60px] at-most-767:pt-[56px]">
        <p className="mb-[16px] font-mono text-[10px] uppercase tracking-[.1em] text-[#969083]">{t("card.how.kicker")}</p>
        <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="card-how">
          {t("card.how.title")}<br />
          <span className="text-[#8a867e]">{t("card.how.subtitle")}</span>
        </h2>
        <ol className="mt-[40px] grid grid-cols-3 gap-[16px] at-most-1023:grid-cols-1">
          {STEPS.map((step, index) => (
            <li className="desk-tile rounded-[24px] bg-[#fdfcfa] px-[26px] pb-[26px] pt-[24px]" key={step.title}>
              <span className="font-mono text-[10px] tracking-[.06em] text-[#9a9186]">{String(index + 1).padStart(2, "0")}</span>
              <h3 className="mt-[4px] text-[18px] font-medium tracking-[-.03em]">{t(step.title)}</h3>
              <p className="mt-[6px] text-pretty text-[14px] leading-[1.6] text-valley-muted">{t(step.copy)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="card-faq" className="mx-auto grid max-w-[1280px] grid-cols-[.8fr_1.4fr] gap-[80px] px-[48px] pb-[110px] at-most-1023:gap-[40px] at-most-1023:px-[32px] at-most-767:grid-cols-1 at-most-767:px-[20px] at-most-767:pb-[70px]">
        <h2 className="text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.15] tracking-[-.045em]" id="card-faq">
          {t("card.faq.title")}
        </h2>
        <dl className="grid gap-[8px]">
          {QUESTIONS.map((item) => (
            <div className="rounded-[20px] bg-[#fdfcfa] px-[22px] py-[18px] shadow-[0_0_0_1px_rgb(40_30_60/.06)]" key={item.question}>
              <dt className="text-[16px] tracking-[-.02em] text-valley-ink">{t(item.question)}</dt>
              <dd className="mt-[6px] text-pretty text-[14px] leading-[1.7] text-valley-muted">{t(item.answer)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
