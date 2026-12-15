"use client";

import { Film, ImageIcon, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { renderLimitMinutes, useCardVideo } from "@/hooks/queries/x-card";
import { useT } from "@/i18n/i18n";
import type { XCard } from "@/types/x-card";
import { CardButton, cardSecondaryLink } from "./card-button";
import { ShareActions, VideoShareActions } from "./card-share";

/** A blob URL for a file, revoked when the file changes or the view unmounts. */
function useObjectUrl(file: File | undefined) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : undefined), [file]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return url;
}

/**
 * Share the card as an image or as the reveal video, which is encoded the first time it's
 * picked. `mine` says this browser made the card, so the post speaks in the first person.
 */
export function CardSharePanel({ card, mine }: { card: XCard; mine: boolean }) {
  const t = useT();
  const [format, setFormat] = useState<"image" | "video">("image");
  const [wantsVideo, setWantsVideo] = useState(false);
  const video = useCardVideo(card, wantsVideo);
  const videoWait = renderLimitMinutes(video.error);
  const videoUrl = useObjectUrl(video.data);

  return (
    <div className="flex w-full flex-col items-center lg:items-start">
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
      {format === "video" && videoUrl ? (
        <video aria-label={t("card.result.videoLabel", { username: card.username })} className="mt-4 aspect-4/5 w-full max-w-[300px] rounded-3xl" controls playsInline preload="auto" src={videoUrl} />
      ) : null}
      <div className="mt-4 flex w-full flex-col items-center gap-3 lg:items-start">
        {format === "image" ? <ShareActions card={card} mine={mine} /> : video.data && videoUrl ? (
          <VideoShareActions card={card} mine={mine} video={{ file: video.data, url: videoUrl }} />
        ) : video.isError ? (
          <div role="status">
            <p className="mb-2 text-sm text-valley-muted">{videoWait === undefined ? t("card.result.videoFailed") : t("card.result.videoLimited", { minutes: videoWait })}</p>
            <button className={cardSecondaryLink} onClick={() => void video.refetch()} type="button"><RotateCcw size={15} /> {t("card.error.retry")}</button>
          </div>
        ) : <CardButton busy>{t("card.result.preparingVideo")}</CardButton>}
      </div>
    </div>
  );
}
