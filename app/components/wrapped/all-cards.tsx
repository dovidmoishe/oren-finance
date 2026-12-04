"use client";

import { Check, Download, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { sceneImagePath, scenesFor, type WrappedSceneKey } from "@/lib/wrapped";
import { zipStored } from "@/lib/zip";
import type { Wrapped, WrappedPrivateStats } from "@/types/wrapped";
import { deliverImage, loadShareFile } from "./wrapped-story";

const LABELS: Record<WrappedSceneKey, string> = {
  intro: "Intro",
  first: "First trade",
  trades: "Trades",
  range: "Range",
  top: "Number one",
  month: "Busiest month",
  clock: "Clock",
  fees: "Fees",
  volume: "Volume",
  plays: "Plays",
  rank: "Rank",
  persona: "Trader type",
  card: "Card",
};

type Loaded = { key: WrappedSceneKey; file: File; url: string };

/**
 * Every card of the year in one row, at the end of the story: tap one to share or save it,
 * or save them all. Phones get one share sheet with every image ("Save N images" puts them
 * in Photos); browsers that can't share several files get one zip instead.
 *
 * The story fetches these while it plays (loadShareFile), so they're usually here already;
 * any still missing load two at a time, so a slow connection fills the row steadily.
 */
export function AllCards({ wrapped, amounts, owner, shareText, authHeaders }: {
  wrapped: Wrapped;
  /** The owner's own figures; without them, only the public cards show. */
  amounts?: WrappedPrivateStats | null;
  owner: boolean;
  shareText: string;
  authHeaders?: () => Promise<HeadersInit | undefined>;
}) {
  const keys = useMemo(() => scenesFor(wrapped.stats, owner ? (amounts ?? wrapped.amounts) : wrapped.amounts, wrapped.ranks), [wrapped, amounts, owner]);
  const [loaded, setLoaded] = useState<Loaded[]>([]);
  const [saved, setSaved] = useState<"saving" | "saved" | null>(null);
  const year = wrapped.stats.year;
  const kind = wrapped.stats.kind;

  useEffect(() => {
    const controller = new AbortController();
    const made: string[] = [];
    void (async () => {
      const headers = owner ? await authHeaders?.() : undefined;
      // Two at a time: one renders on the server while the other downloads.
      const queue = [...keys];
      const worker = async () => {
        for (let key = queue.shift(); key; key = queue.shift()) {
          if (controller.signal.aborted) return;
          let file: File;
          try {
            file = await loadShareFile(owner, sceneImagePath(wrapped.id, key, kind), `oren-wrapped-${year}-${key}.png`, headers);
          } catch {
            continue; // That card couldn't be made; the rest still load.
          }
          if (controller.signal.aborted) return;
          const objectUrl = URL.createObjectURL(file);
          made.push(objectUrl);
          const card = { key, file, url: objectUrl };
          setLoaded((list) => [...list.filter((item) => item.key !== key), card]);
        }
      };
      await Promise.all([worker(), worker()]);
    })();
    return () => {
      controller.abort();
      for (const url of made) URL.revokeObjectURL(url);
      setLoaded([]);
    };
  }, [keys, wrapped.id, kind, year, owner, authHeaders]);

  const ordered = keys.flatMap((key) => loaded.filter((item) => item.key === key));
  const ready = ordered.length === keys.length && keys.length > 0;

  const saveAll = async () => {
    const files = ordered.map((item) => item.file);
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, text: shareText });
        setSaved("saved");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        // Refused for any other reason: fall through to the zip.
      }
    }
    setSaved("saving");
    const entries = await Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([zipStored(entries)], { type: "application/zip" }));
    link.download = `oren-wrapped-${year}.zip`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    setSaved("saved");
  };

  if (!keys.length) return null;
  return (
    <section aria-label="All your cards" className="mt-8">
      <div className="flex items-center justify-between gap-4">
        <p className="text-[12px] font-medium uppercase tracking-[.14em] text-white/55">All your cards</p>
        <button
          aria-live="polite"
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/12 px-3 text-[13px]! font-medium! backdrop-blur-xl transition-[background-color,transform] hover:bg-white/22 focus-visible:outline-2 focus-visible:outline-white active:scale-95 disabled:cursor-wait disabled:opacity-60"
          disabled={!ready || saved === "saving"}
          onClick={() => void saveAll()}
          type="button"
        >
          {saved === "saved" ? <Check aria-hidden className="size-3.5" /> : ready && saved !== "saving" ? <Download aria-hidden className="size-3.5" /> : <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />}
          {saved === "saved" ? "Saved" : ready ? `Save all ${keys.length}` : `Preparing ${ordered.length}/${keys.length}`}
        </button>
      </div>
      <ul className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {keys.map((key) => {
          const item = ordered.find((entry) => entry.key === key);
          return (
            <li className="shrink-0" key={key}>
              <button
                aria-label={item ? `Share or save the ${LABELS[key]} card` : `${LABELS[key]} card, loading`}
                className="block aspect-[9/16] w-[56px] overflow-hidden rounded-[9px] bg-white/10 shadow-[0_0_0_1px_rgb(255_255_255/.14),0_10px_24px_-12px_rgb(0_0_0/.6)] transition-transform duration-200 ease-out hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-default md:w-[64px]"
                disabled={!item}
                onClick={() => item && deliverImage(item.file, shareText)}
                title={LABELS[key]}
                type="button"
              >
                {item ? (
                  // eslint-disable-next-line @next/next/no-img-element -- A local object URL for a card already in hand.
                  <img alt="" className="size-full object-cover" src={item.url} />
                ) : (
                  <span aria-hidden className="block size-full animate-pulse bg-white/10 motion-reduce:animate-none" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
