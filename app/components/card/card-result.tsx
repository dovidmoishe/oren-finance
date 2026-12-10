"use client";

import { ArrowUpRight, Film, ImageIcon, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { renderLimitMinutes, useCardVideo, useDeleteXCard } from "@/hooks/queries/x-card";
import { useT } from "@/i18n/i18n";
import { cardRarity, RARITY_FOIL } from "@/lib/x-card";
import type { XCard } from "@/types/x-card";
import { CardButton, cardSecondaryLink } from "./card-button";
import { CardBasket } from "./card-basket";
import { ShareActions, VideoShareActions } from "./card-share";
import { TradingCard } from "./trading-card";

export const cardHeading = "text-[clamp(2.4rem,5vw,3.9rem)] font-medium leading-[1] tracking-[-.055em] text-balance";

/** A flash in the card's foil colours as it flips in, settling into a soft halo. */
function RarityGlow({ id }: { id: string }) {
  const foil = RARITY_FOIL[cardRarity(id)];
  const glow = { backgroundImage: `radial-gradient(closest-side, ${foil.via}, ${foil.from} 45%, transparent)` };
  return (
    <>
      <span aria-hidden className="pointer-events-none absolute inset-[-12%] -z-1 rounded-full opacity-60 blur-2xl" style={glow} />
      <span aria-hidden className="pointer-events-none absolute inset-[-12%] -z-1 rounded-full opacity-0 blur-xl animate-[rarity-burst_1.2s_ease-out_.35s_both] motion-reduce:animate-none" style={glow} />
    </>
  );
}

/** A blob URL for a file, revoked when the file changes or the view unmounts. */
function useObjectUrl(file: File | undefined) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : undefined), [file]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return url;
}

export function CardResult({ card, onDeleted, onReadPosts }: { card: XCard; onDeleted: () => void; onReadPosts: () => void }) {
  const t = useT();
  const [format, setFormat] = useState<"image" | "video">("image");
  // The video is encoded on demand, the first time someone picks it.
  const [wantsVideo, setWantsVideo] = useState(false);
  const video = useCardVideo(card, wantsVideo);
  const videoWait = renderLimitMinutes(video.error);
  const videoUrl = useObjectUrl(video.data);

  return (
    <div className="grid min-w-0 gap-y-4 text-center lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-x-12 lg:gap-y-0 lg:text-left">
      <h1 className={`${cardHeading} at-most-767:text-[clamp(1.45rem,6.6vw,2rem)]! lg:col-start-1 lg:row-start-1 lg:self-end`} id="card-heading">
        {t("card.result.pulled", { rarity: cardRarity(card.id) })}<span className="block text-valley-muted at-most-767:hidden">{t("card.result.shareOnX")}</span>
      </h1>
      <div className="relative mx-auto grid w-full max-w-[420px] place-items-center py-2 text-left at-most-767:max-w-[300px] lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <RarityGlow id={card.id} />
        {format === "video" && videoUrl ? (
          <video aria-label={t("card.result.videoLabel", { username: card.username })} className="aspect-4/5 w-full rounded-3xl" controls playsInline preload="auto" src={videoUrl} />
        ) : (
          <div className="w-full [perspective:1400px]">
            <div className="animate-[card-reveal_.9s_cubic-bezier(.2,.8,.2,1)] [transform-style:preserve-3d] motion-reduce:animate-none">
              <TradingCard card={card} className="mx-auto" />
            </div>
          </div>
        )}
      </div>
      <CardBasket card={card} className="mx-auto w-full max-w-[420px] at-most-767:max-w-[300px] lg:col-start-2 lg:row-start-3" viewer="owner" />
      <div className="mx-auto flex w-full max-w-[420px] flex-col items-center lg:col-start-1 lg:row-start-2 lg:mx-0 lg:max-w-none lg:items-start lg:self-start lg:pt-6">
        <div aria-label={t("card.result.format")} className="inline-flex rounded-full bg-white/75 p-1 ring-1 ring-valley-line" role="group">
          {(["image", "video"] as const).map((option) => (
            <button
              key={option}
              aria-pressed={format === option}
              className="inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-valley-ink aria-pressed:text-white"
              onClick={() => {
                setFormat(option);
                if (option === "video") setWantsVideo(true);
              }}
              type="button"
            >
              {option === "image" ? <ImageIcon aria-hidden size={15} /> : <Film aria-hidden size={15} />}
              {option === "image" ? t("card.result.image") : t("card.result.video")}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-col items-center gap-3 at-most-767:w-full lg:items-start">
          {format === "image" ? <ShareActions card={card} /> : video.data && videoUrl ? (
            <VideoShareActions card={card} video={{ file: video.data, url: videoUrl }} />
          ) : video.isError ? (
            <div role="status">
              <p className="mb-2 text-sm text-valley-muted">{videoWait === undefined ? t("card.result.videoFailed") : t("card.result.videoLimited", { minutes: videoWait })}</p>
              <button className={cardSecondaryLink} onClick={() => void video.refetch()} type="button"><RotateCcw size={15} /> {t("card.error.retry")}</button>
            </div>
          ) : <CardButton busy>{t("card.result.preparingVideo")}</CardButton>}
        </div>
      </div>
      <CardFooter card={card} onDeleted={onDeleted} onReadPosts={onReadPosts} />
    </div>
  );
}

function CardFooter({ card, onDeleted, onReadPosts }: { card: XCard; onDeleted: () => void; onReadPosts: () => void }) {
  const t = useT();
  const { authenticated, userId, x, getAccessToken } = useOrenAuth();
  const deletion = useDeleteXCard(authenticated ? userId : undefined, x?.username, getAccessToken);
  const [confirming, setConfirming] = useState(false);
  const remove = () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    deletion.mutate(card.id, { onSuccess: onDeleted });
  };
  const quiet =
    "inline-flex min-h-[36px] items-center gap-[6px] rounded-full px-[10px] text-[13px]! text-valley-muted transition-colors hover:text-valley-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60";
  return (
    <div className="mt-6 flex flex-col gap-[14px] border-t border-valley-line/80 pt-[22px] lg:col-span-2 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center justify-center gap-[8px] lg:justify-start">
        <span className="text-[13px] text-valley-muted">{t("card.footer.lookCloser")}</span>
        {card.picks.map((pick) => (
          // A full page load: the app starts its own sign-in, and a second one in this page never finishes.
          <a
            className="inline-flex min-h-[34px] items-center gap-[4px] rounded-full bg-white/80 px-[12px] text-[13px] font-medium text-valley-ink shadow-[0_0_0_1px_rgb(40_30_60/.08)] transition-shadow hover:shadow-[0_0_0_1px_rgb(40_30_60/.18)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={`/app/stocks/${encodeURIComponent(pick.assetId)}`}
            key={pick.ticker}
          >
            {pick.ticker} <ArrowUpRight aria-hidden className="size-[13px] text-valley-muted" />
          </a>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-[6px]" role="status">
        {deletion.isError ? <span className="text-[13px] text-valley-muted">{t("card.footer.deleteFailed")}</span> : null}
        {card.source === "interests" ? (
          <button className={quiet} onClick={onReadPosts} type="button">
            <RotateCcw aria-hidden className="size-[14px]" /> {t("card.footer.readPosts")}
          </button>
        ) : null}
        <button className={quiet} disabled={deletion.isPending} onBlur={() => setConfirming(false)} onClick={remove} type="button">
          {deletion.isPending ? <LoaderCircle aria-hidden className="size-[14px] animate-spin motion-reduce:animate-none" /> : <Trash2 aria-hidden className="size-[14px]" />}
          {confirming ? t("card.footer.confirmDelete") : t("card.footer.delete")}
        </button>
      </div>
    </div>
  );
}
