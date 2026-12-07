"use client";

import "@fontsource-variable/inter/opsz.css";
import { Play, Wallet } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import { kindWords, personaCopy, possessive, shortName } from "@/lib/wrapped";
import type { Wrapped } from "@/types/wrapped";
import { createTrack, type Track } from "./track";
import { WrappedCard } from "./wrapped-card";
import { Finale } from "./wrapped-experience";
import { preloadPaintings, WrappedStory } from "./wrapped-story";

/** A shared Wrapped as visitors see it: the card, their story with music, and a way to get one. */
export function SharedWrapped({ wrapped }: { wrapped: Wrapped }) {
  const [open, setOpen] = useState(false);
  const track = useRef<Track | null>(null);
  const [trackReady, setTrackReady] = useState<Track | null>(null);
  const persona = personaCopy(wrapped.stats);
  useEffect(() => () => track.current?.destroy(), []);
  // Download the music and paintings while the visitor reads the card, so Play is instant.
  useEffect(() => {
    track.current ??= createTrack();
    preloadPaintings(wrapped);
  }, [wrapped]);

  const play = useCallback(() => {
    track.current ??= createTrack();
    track.current.seek(0);
    void track.current.play();
    setTrackReady(track.current);
    setOpen(true);
  }, []);

  return (
    <>
      <div className="pb-[40px] pt-[56px] at-most-767:pt-[32px]">
        <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:gap-16">
          <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
            <h1 className="text-[clamp(2.4rem,5vw,4rem)] font-medium leading-[1.02] tracking-[-.055em] text-balance">
              {possessive(shortName(wrapped))} year in {kindWords(wrapped.stats.kind).market},
              <span className="block text-valley-muted">wrapped.</span>
            </h1>
            <p className="mt-5 max-w-[440px] text-pretty text-[16px] leading-[1.6] text-[#474139]">
              {persona.title}. {persona.line} Play their year, then find out what kind of trader you are.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
              <Button onClick={play} size="xl" variant="primary">
                <Play aria-hidden className="size-3.5 fill-current" /> Play their Wrapped
              </Button>
              <ButtonLink href="/wrapped" size="xl" variant="secondary">
                <Wallet aria-hidden className="size-4" strokeWidth={1.75} /> Get your Wrapped
              </ButtonLink>
            </div>
            <p className="mt-5 max-w-[380px] text-pretty text-[12.5px] leading-[1.6] text-[#8a8378]">Made from public onchain trades. For fun, not financial advice.</p>
          </div>
          <div className="relative order-first mx-auto w-full max-w-[380px] lg:order-none">
            <WrappedCard wrapped={wrapped} />
          </div>
        </div>
      </div>
      {open && trackReady ? (
        <WrappedStory
          amounts={wrapped.amounts}
          finale={<Finale owner={false} wrapped={wrapped} />}
          onClose={() => {
            trackReady.pause();
            setOpen(false);
          }}
          owner={false}
          shareId={wrapped.id}
          track={trackReady}
          wrapped={wrapped}
        />
      ) : null}
    </>
  );
}
