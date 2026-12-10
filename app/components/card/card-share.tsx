"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Download, Ellipsis, Share2 } from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { cardImageQuery } from "@/hooks/queries/x-card";
import { useAnchoredPopover } from "@/hooks/use-anchored-popover";
import { useT } from "@/i18n/i18n";
import { cardImagePath, cardShareUrl, shareCaption, shareIntentUrl } from "@/lib/x-card";
import { recordCardAction } from "@/services/x-card-service";
import type { XCard } from "@/types/x-card";
import { cardMenuLink, cardPrimaryLink, cardSecondaryLink } from "./card-button";
import { XLogo } from "./x-logo";

const shareToolbar = "flex flex-wrap items-center justify-center gap-2 at-most-767:w-full at-most-767:flex-nowrap lg:justify-start";
const noop = () => () => {};

/** Touch screens whose share sheet takes files: there it opens the X app with the image. */
function canShareFiles() {
  try {
    return (
      window.matchMedia("(pointer: coarse)").matches &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [new File([""], "card.png", { type: "image/png" })] })
    );
  } catch {
    // Documented fallback: browsers that throw here can't share files.
    return false;
  }
}

function subscribePhone(change: () => void) {
  const media = window.matchMedia("(max-width: 767px)");
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
const isPhone = () => window.matchMedia("(max-width: 767px)").matches;

const isCancel = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

/** Clears a "copied" confirmation after a moment. */
function useFlag() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOn(false), 1_800);
    return () => clearTimeout(timer);
  }, [on]);
  return [on, setOn] as const;
}

/** On phones, the secondary actions fold into a menu. */
function MoreActions({ children }: { children: React.ReactNode }) {
  const t = useT();
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const id = useId();
  const { trigger, menu, onBeforeToggle, onToggle } = useAnchoredPopover();
  if (!phone) return <>{children}</>;
  return (
    <>
      <button aria-label={t("card.share.more")} className={cardSecondaryLink} popoverTarget={id} ref={trigger} type="button">
        <Ellipsis aria-hidden size={20} />
      </button>
      <div aria-label={t("card.share.options")} className="fixed inset-auto m-0 w-48 rounded-xl border border-valley-line bg-white p-1 shadow-lg" id={id} onBeforeToggle={onBeforeToggle} onToggle={onToggle} popover="auto" ref={menu}>
        <div className="grid" onClick={() => menu.current?.hidePopover()}>{children}</div>
      </div>
    </>
  );
}

/**
 * Phones (and Safari) can hand the card image straight to the X app with the text, so
 * the post lands as a native image. Elsewhere, Post on X opens X with the text and link.
 * `mine` (this browser made the card) writes the text in the first person.
 */
export function ShareActions({ card, mine }: { card: XCard; mine: boolean }) {
  const t = useT();
  const nativeShare = useSyncExternalStore(noop, canShareFiles, () => false);
  // Load the image ahead of the tap: share sheets (iOS Safari above all) refuse a share that
  // waited on the network, so the share button only appears once the file is in hand.
  const image = useQuery({ ...cardImageQuery(card), enabled: nativeShare });
  const [copied, setCopied] = useFlag();
  const [shareFailed, setShareFailed] = useState(false);
  const file = nativeShare && !shareFailed ? image.data : undefined;

  const share = async (ready: File) => {
    try {
      await navigator.share({ files: [ready], text: shareCaption(card, mine) });
      recordCardAction(card.id, "share");
    } catch (error) {
      // Cancelling the share sheet is fine. Anything else swaps in the Post on X link: opening
      // a window here, after an await, would be stopped by popup blockers.
      if (!isCancel(error)) setShareFailed(true);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(cardShareUrl(card.id));
      recordCardAction(card.id, "copy");
      setCopied(true);
    } catch {
      // Documented fallback: a blocked clipboard leaves the link in the address bar.
    }
  };

  const copyLabel = copied ? t("card.share.linkCopied") : t("card.share.copyLink");
  const postLink = (
    <a className={file ? cardMenuLink : cardPrimaryLink} href={shareIntentUrl(card, mine)} onClick={() => recordCardAction(card.id, "post")} rel="noopener noreferrer" target="_blank">
      <XLogo className="size-[15px]" /> {t("card.share.postOnX")}
    </a>
  );
  return (
    <div className={shareToolbar}>
      {file ? (
        <button className={cardPrimaryLink} onClick={() => void share(file)} type="button">
          <Share2 aria-hidden size={16} />
          {t("card.share.shareCard")}
        </button>
      ) : postLink}
      <MoreActions>
        {file ? postLink : null}
        <a className={cardMenuLink} download href={cardImagePath(card.id, true)} onClick={() => recordCardAction(card.id, "download")}>
          <Download aria-hidden size={16} /> {t("card.share.downloadImage")}
        </a>
        <button aria-label={copyLabel} className={`${cardMenuLink} md:w-12 md:px-0`} onClick={() => void copyLink()} title={t("card.share.copyLink")} type="button">
          {copied ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />} <span className="md:sr-only">{copyLabel}</span>
        </button>
      </MoreActions>
      <span aria-live="polite" className="sr-only">{copied ? t("card.share.linkCopied") : ""}</span>
    </div>
  );
}

export type CardVideo = { file: File; url: string };

export function VideoShareActions({ card, mine, video }: { card: XCard; mine: boolean; video: CardVideo }) {
  const t = useT();
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useFlag();
  const [manualCopy, setManualCopy] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const caption = shareCaption(card, mine);
  const native = !!navigator.canShare?.({ files: [video.file] });

  async function share() {
    setSharing(true);
    setShareFailed(false);
    try {
      await navigator.share({ files: [video.file], text: caption });
      recordCardAction(card.id, "share");
    } catch (error) {
      if (!isCancel(error)) setShareFailed(true);
    } finally {
      setSharing(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      recordCardAction(card.id, "copy");
      setCopied(true);
    } catch {
      // Documented fallback: show the caption to copy by hand.
      setManualCopy(true);
    }
  }

  const download = (className: string) => (
    <a className={className} download={video.file.name} href={video.url} onClick={() => recordCardAction(card.id, "download")}>
      <Download aria-hidden size={16} /> {t("card.share.downloadVideo")}
    </a>
  );
  return (
    <>
      <div className={shareToolbar}>
        {native ? (
          <button className={cardPrimaryLink} disabled={sharing} onClick={() => void share()} type="button"><Share2 aria-hidden size={16} /> {t("card.share.shareVideo")}</button>
        ) : download(cardPrimaryLink)}
        <MoreActions>
          {native ? download(cardMenuLink) : null}
          <button className={cardMenuLink} onClick={() => void copy()} type="button">{copied ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />}{copied ? t("card.share.captionCopied") : t("card.share.copyCaption")}</button>
        </MoreActions>
      </div>
      {shareFailed || !native ? <p className="text-sm text-valley-muted" role="status">{t("card.share.attachHint")}</p> : null}
      {manualCopy ? <textarea aria-label={t("card.share.captionLabel")} className="w-full rounded-xl border border-valley-line p-3 text-sm" onFocus={(event) => event.target.select()} readOnly rows={5} value={caption} /> : null}
    </>
  );
}
