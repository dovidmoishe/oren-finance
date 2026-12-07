'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCcw as RefreshCcwIcon } from "lucide-react";

import { OrenLogo } from '@/components/brand/oren-logo';

export function AgentConversationDemo() {
  const root = useRef<HTMLDivElement>(null);
  const [beat, setBeat] = useState(4);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let started = false;
    const motionChange = () => {
      setReduced(media.matches);
      if (media.matches) { setBeat(4); setPlaying(false); }
    };
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting);
      setReduced(media.matches);
      if (entry.isIntersecting && !started && !media.matches) {
        started = true;
        setBeat(0);
        setPlaying(true);
      }
    }, { threshold: 0.3 });
    if (root.current) observer.observe(root.current);
    media.addEventListener('change', motionChange);
    return () => { observer.disconnect(); media.removeEventListener('change', motionChange); };
  }, []);

  useEffect(() => {
    if (!playing || !visible || reduced || beat === 4) return;
    const timer = window.setTimeout(() => setBeat(value => value + 1), [400, 1600, 2600, 1900][beat]);
    return () => window.clearTimeout(timer);
  }, [beat, playing, visible, reduced]);

  const reveal = (shown: boolean) => `t-stagger${shown ? ' is-shown' : ''}`;
  return <div ref={root} className="relative mx-auto max-w-[640px] overflow-hidden rounded-[24px] bg-white shadow-lift">
    <div className="flex items-center justify-between gap-[12px] border-b border-valley-line px-[22px] py-[14px] at-most-640:px-[14px]">
      <span className="flex items-center gap-[9px] text-[14px]"><OrenLogo size={25} /><strong className="font-medium">Oren</strong><span className="ml-[4px] text-[12.5px] text-paper-500">Example</span></span>
      {!reduced && <button type="button" className="inline-flex min-h-[32px] cursor-pointer items-center gap-[6px] rounded-full px-[10px] text-[12px] text-valley-muted transition-colors hover:bg-paper-100 hover:text-valley-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={() => {
        if (beat === 4) { setBeat(0); setPlaying(true); }
        else setPlaying(value => !value);
      }}><RefreshCcwIcon size={14} aria-hidden="true" />{beat === 4 ? 'Replay' : playing ? 'Pause' : 'Play'}</button>}
    </div>
    <div className="grid gap-[14px] px-[26px] py-[22px] at-most-640:p-[16px]" aria-hidden="true">
      <div className={reveal(beat >= 1)}><div className={"t-stagger-line ml-auto w-fit max-w-[90%] rounded-[18px] rounded-br-[5px] bg-valley-ink px-[18px] py-[11px] text-[15px] leading-[1.5] text-white at-most-640:px-[14px] at-most-640:text-[13px]"}>Buy $5 of NVIDIA.</div></div>
      <div className="relative min-w-0">
        {beat === 1 && <span className="absolute left-[18px] top-[18px] text-[13px] text-valley-muted">Checking your limits<span>…</span></span>}
        <div className={reveal(beat >= 2)}><div className={"t-stagger-line w-[min(100%,390px)] rounded-[18px] rounded-tl-[5px] bg-paper-100 px-[18px] py-[14px] text-[17px] leading-[1.45] tracking-[-.02em] at-most-640:px-[14px] at-most-640:text-[15px] [&_strong]:font-medium"}>
          <p>Bought <strong>$5 of NVIDIA.</strong></p>
          <div className="mt-[12px] flex justify-between gap-[12px] border-t border-paper-200 pt-[10px] font-mono text-[11px] tracking-normal text-paper-600 at-most-640:text-[10px]"><span>0.024 NVDA</span><span>$45 left today</span></div>
        </div></div>
      </div>
      <div className={reveal(beat >= 3)}><div className={"t-stagger-line ml-auto w-fit max-w-[90%] rounded-[18px] rounded-br-[5px] bg-valley-ink px-[18px] py-[11px] text-[15px] leading-[1.5] text-white at-most-640:px-[14px] at-most-640:text-[13px]"}>Sell all my Tesla.</div></div>
      <div className="relative min-w-0">
        {beat === 3 && <span className="absolute left-[18px] top-[18px] text-[13px] text-valley-muted">Preparing your review<span>…</span></span>}
        <div className={reveal(beat >= 4)}><div className={"t-stagger-line w-[min(100%,390px)] rounded-[18px] rounded-tl-[5px] bg-paper-100 px-[18px] py-[14px] text-[17px] leading-[1.45] tracking-[-.02em] at-most-640:px-[14px] at-most-640:text-[15px] [&_strong]:font-medium"}>
          <p>That’s <strong>$82.10</strong>, above your limit.</p>
        </div></div>
      </div>
    </div>
    <p className="sr-only">Example: You ask to buy $5 of NVIDIA. Oren buys 0.024 NVDA within your $25 per-trade limit, leaving $45 today. You ask to sell all your Tesla. The $82.10 trade exceeds your limit. Prices and amounts are illustrative.</p>
    <div className="flex items-center justify-center gap-[7px] border-t border-valley-line p-[13px] text-[11.5px] text-valley-muted"><span aria-hidden className="size-[6px] rounded-full bg-brand" />Your wallet. Your limits. Your call.</div>
  </div>;
}
