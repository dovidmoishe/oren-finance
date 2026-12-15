import Image from "next/image";
import { Check, FileText } from "lucide-react";
import { stockLogos } from "@/components/landing/stock-logos";

const cardClass = "w-full rounded-[16px] bg-white shadow-[0_0_0_1px_rgb(40_30_60/.08),0_16px_34px_-22px_rgb(70_50_90/.5)]";

export function ResearchVisual() {
  return <div className={`${cardClass} max-w-[260px] p-[12px]`}>
    <p className="flex items-center gap-[7px] text-[12.5px] text-[#2b2722]"><Image alt="" className="rounded-full" height={16} src={stockLogos.NVDA} width={16} />Nvidia research</p>
    <div className="mt-[8px] grid gap-[6px]">
      {["Company facts", "Cited report", "Your position"].map((label) => <span className="flex items-center gap-[7px] text-[12px] text-valley-muted" key={label}><FileText aria-hidden className="text-brand-text" size={13} strokeWidth={1.5} />{label}</span>)}
    </div>
  </div>;
}

export function RuleVisual() {
  return <div className={`${cardClass} max-w-[260px] p-[12px]`}>
    <p className="font-mono text-[9.5px] uppercase tracking-[.1em] text-[#9a9186]">Example rule</p>
    <div className="mt-[8px] grid gap-[6px] text-[12.5px] text-[#2b2722]">
      <span className="flex items-center gap-[7px]"><span className="w-[38px] font-mono text-[10px] uppercase tracking-[.06em] text-brand-text">When</span><Image alt="" className="rounded-full" height={16} src={stockLogos.NVDA} width={16} />NVDA falls 5% in a day</span>
      <span className="flex items-center gap-[7px]"><span className="w-[38px] font-mono text-[10px] uppercase tracking-[.06em] text-brand-text">Do</span>Buy $25</span>
      <span className="flex items-center gap-[7px]"><span className="w-[38px] font-mono text-[10px] uppercase tracking-[.06em] text-brand-text">Cap</span>$50 a day</span>
    </div>
  </div>;
}

export function LimitsVisual() {
  return <div className="flex flex-wrap justify-center gap-[6px]">
    {["Rule matched", "Per trade", "24 hours", "Grant active"].map((label) => <span className="inline-flex items-center gap-[4px] rounded-full border border-brand-line bg-brand-soft px-[9px] py-[4px] text-[12px] font-medium text-brand-text" key={label}><Check aria-hidden size={12} strokeWidth={2.6} />{label}</span>)}
  </div>;
}
