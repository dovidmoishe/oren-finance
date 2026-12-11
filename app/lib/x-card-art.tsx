import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { ImageResponse } from "next/og";
import { inlineImage } from "@/lib/inline-image";
import { RenderBusyError, renderQueue } from "@/lib/render-queue";
import { VisitorLimitError, type Admission } from "@/lib/visitor-quota";
import type { XCard, XCardPick } from "@/types/x-card";
import { cardHero, cardNumber, cardRarity, clip, displayName, heroSize, ownerLineSize, RARITY_FOIL, withArticle, type Rarity } from "@/lib/x-card";
import { CAPTION_HEIGHT } from "@/lib/x-card-video";

// Satori draws these images and only understands inline style objects, so this file is
// the one place the card uses them. The page draws the same card with Tailwind in
// components/card/trading-card.tsx; keep the two in step.

const INK = "#15110d";
const PANEL = "#221c16";
const SOFT = "#a59d91";
const MUTED = "#6f685e";
const MIST = "254, 251, 245";
const CARD_W = 380;
const CARD_H = 532;
/** The picture window's height: shorter than it was so the hero line has room for two lines. */
const WINDOW_H = 220;
/** Hero line sizes per `heroSize` step, as on the page's card. */
const HERO_PX = { lg: 26, md: 22, sm: 19 } as const;

type Font = { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: "normal" };
let fonts: Promise<Font[]> | undefined;
let assets: Promise<{ meadow: string; mark: string }> | undefined;

function loadFonts() {
  const file = (subset: string, weight: number) =>
    readFile(join(process.cwd(), `node_modules/@fontsource/onest/files/onest-${subset}-${weight}-normal.woff`));
  fonts ??= Promise.all(
    ([400, 500, 600, 700] as const).flatMap((weight) =>
      ["latin", "latin-ext"].map(async (subset) => ({ name: "Onest", data: await file(subset, weight), weight, style: "normal" as const })),
    ),
  );
  return fonts;
}

function loadAssets() {
  assets ??= Promise.all([
    readFile(join(process.cwd(), "public/card/meadow.jpg"), "base64"),
    readFile(join(process.cwd(), "public/oren-mark.svg"), "base64"),
  ]).then(([meadow, mark]) => ({
    meadow: `data:image/jpeg;base64,${meadow}`,
    mark: `data:image/svg+xml;base64,${mark}`,
  }));
  return assets;
}

// The bundled font covers Latin scripts. Other names fall back to the @handle.
const LATIN_TEXT = /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+$/u;

/** Text the bundled font can draw, without emoji; undefined when nothing drawable is left. */
function drawable(text: string) {
  const clean = text.replace(/\p{Extended_Pictographic}|️|‍/gu, "").replace(/\s+/g, " ").trim();
  return clean && LATIN_TEXT.test(clean) ? clean : undefined;
}

function cardName(card: XCard) {
  return clip(drawable(displayName(card)) ?? `@${card.username}`, 30);
}

/** The hero line: the label, else the name (both cut to what two lines can hold). */
function heroLine(card: XCard) {
  return clip(drawable(cardHero(card)) ?? cardName(card), 44);
}

function foil(rarity: Rarity) {
  const colors = RARITY_FOIL[rarity];
  return `linear-gradient(135deg, ${colors.from} 0%, ${colors.via} 45%, ${colors.to} 100%)`;
}

type Art = { card: XCard; rarity: Rarity; avatar?: string; logos: (string | undefined)[]; mark: string; meadow: string };

function StatRow({ pick, logo, u }: { pick: XCardPick; logo?: string; u: (n: number) => number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: u(9), padding: `${u(2)}px ${u(2)}px` }}>
      {logo ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: u(26), height: u(26), borderRadius: 999, background: "#ffffff" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
          <img alt="" height={u(18)} src={logo} style={{ objectFit: "contain" }} width={u(18)} />
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: u(26), height: u(26), borderRadius: 999, background: "#f4f1fd", color: "#5d4b89", fontSize: u(12), fontWeight: 700 }}>
          {pick.name.trim().charAt(0).toUpperCase() || pick.ticker.charAt(0)}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: u(5), fontSize: u(13.5), fontWeight: 600, color: "#ffffff" }}>
          {pick.ticker.length > 10 ? `${pick.ticker.slice(0, 9)}…` : pick.ticker}
          <span style={{ fontWeight: 400, color: SOFT, fontSize: u(12.5) }}>{pick.name.length > 18 ? `${pick.name.slice(0, 17)}…` : pick.name}</span>
        </div>
        {pick.theme ? (
          <div style={{ display: "flex", fontSize: u(11), color: SOFT, marginTop: u(1) }}>{pick.theme.length > 40 ? `${pick.theme.slice(0, 39)}…` : pick.theme}</div>
        ) : null}
      </div>
      {pick.posts > 0 ? <div style={{ display: "flex", fontSize: u(18), fontWeight: 600, color: "#ffffff" }}>{pick.posts}</div> : null}
    </div>
  );
}

/** The collectible card at `scale` × 380 px wide. */
function CardArt({ card, rarity, avatar, logos, mark, meadow, scale, shadow = true }: Art & { scale: number; shadow?: boolean }) {
  const u = (n: number) => Math.round(n * scale * 100) / 100;
  const colors = RARITY_FOIL[rarity];
  const windowW = CARD_W - 18 - 24;
  const hero = heroLine(card);
  const heroPx = HERO_PX[heroSize(hero)];
  return (
    <div style={{ display: "flex", width: u(CARD_W), height: u(CARD_H), padding: u(9), borderRadius: u(30), backgroundImage: foil(rarity), ...(shadow ? { boxShadow: `0 ${u(40)}px ${u(80)}px -${u(30)}px rgba(30, 20, 50, 0.7)` } : {}) }}>
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", borderRadius: u(22), background: INK, padding: `${u(10)}px ${u(12)}px ${u(11)}px`, color: "#ffffff" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: u(22) }}>
          <div style={{ display: "flex", alignItems: "center", gap: u(6), fontSize: u(11), fontWeight: 600, letterSpacing: u(2) }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
            <img alt="" height={u(16)} src={mark} width={u(16)} />
            OREN
          </div>
          <div style={{ display: "flex", fontSize: u(11), color: SOFT, letterSpacing: u(0.6) }}>{cardNumber(card.number)}</div>
        </div>

        <div style={{ display: "flex", position: "relative", marginTop: u(8), width: u(windowW), height: u(WINDOW_H), borderRadius: u(16), overflow: "hidden", background: "#2a221a" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
          <img alt="" height={u(WINDOW_H)} src={avatar ?? meadow} style={{ position: "absolute", top: 0, left: 0, objectFit: "cover" }} width={u(windowW)} />
          {avatar ? null : (
            <div style={{ position: "absolute", top: 0, left: 0, width: u(windowW), height: u(WINDOW_H), display: "flex", alignItems: "center", justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
              <img alt="" height={u(100)} src={mark} width={u(100)} />
            </div>
          )}
          <div style={{ position: "absolute", left: 0, bottom: 0, width: u(windowW), height: u(90), display: "flex", backgroundImage: "linear-gradient(0deg, rgba(21, 17, 13, 0.55), rgba(21, 17, 13, 0))" }} />
          <div style={{ position: "absolute", top: 0, left: 0, width: u(windowW), display: "flex", justifyContent: "center" }}>
            <div style={{ display: "flex", padding: `${u(3)}px ${u(16)}px ${u(5)}px`, borderRadius: `0 0 ${u(12)}px ${u(12)}px`, backgroundImage: foil(rarity), color: colors.ink, fontSize: u(11.5), fontWeight: 600 }}>
              {rarity}
            </div>
          </div>
          <div style={{ position: "absolute", left: 0, bottom: 0, width: u(windowW), display: "flex", justifyContent: "center" }}>
            <div style={{ display: "flex", maxWidth: u(windowW * 0.78), padding: `${u(6)}px ${u(16)}px ${u(3)}px`, borderRadius: `${u(14)}px ${u(14)}px 0 0`, background: INK, fontSize: u(13), fontWeight: 600 }}>
              {`@${clip(card.username, 20)}`}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: u(11), padding: `0 ${u(2)}px` }}>
          <div style={{ display: "block", fontSize: u(heroPx), fontWeight: 600, letterSpacing: -u(heroPx * 0.035), lineHeight: 1.08, maxHeight: u(heroPx * 1.08 * 2 + 1), overflow: "hidden", lineClamp: 2 }}>{hero}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: u(10), padding: `${u(8)}px ${u(10)}px`, borderRadius: u(16), background: PANEL, flex: 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: `0 ${u(2)}px`, fontSize: u(9.5), fontWeight: 500, letterSpacing: u(1.3), color: "#8f877b" }}>
            <span>{card.source === "interests" ? "INTERESTS IN STOCKS" : "TIMELINE IN STOCKS"}</span>
            {card.source === "interests" ? null : <span>POSTS</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: u(5), marginTop: u(6) }}>
            {card.picks.map((pick, index) => (
              <StatRow key={pick.ticker} logo={logos[index]} pick={pick} u={u} />
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "center", marginTop: u(8), fontSize: u(9.5), color: "#7d756a" }}>
          oren.finance/card · For fun, not a recommendation
        </div>
      </div>
    </div>
  );
}

/** Link preview, 1200×630: the card beside the headline on the painted meadow. */
function Landscape(art: Art) {
  return (
    <div style={{ display: "flex", position: "relative", width: 1200, height: 630, fontFamily: "Onest", color: "#120f0b", background: `rgb(${MIST})` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
      <img alt="" height={630} src={art.meadow} style={{ position: "absolute", top: 0, left: 0, objectFit: "cover" }} width={1200} />
      <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, display: "flex", backgroundImage: `linear-gradient(90deg, rgba(${MIST}, 0.95) 0%, rgba(${MIST}, 0.86) 40%, rgba(${MIST}, 0.25) 64%, rgba(${MIST}, 0.05) 100%)` }} />
      <div style={{ position: "absolute", left: 72, top: 64, bottom: 60, width: 560, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
          <img alt="" height={38} src={art.mark} width={38} />
          <div style={{ display: "flex", fontSize: 21, fontWeight: 600, letterSpacing: 3.4 }}>OREN</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 21, fontWeight: 500, color: MUTED }}>
            <div style={{ display: "flex", width: 12, height: 12, borderRadius: 999, backgroundImage: foil(art.rarity) }} />
            {`${art.rarity} card ${cardNumber(art.card.number)}`}
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 24, fontSize: 66, fontWeight: 500, letterSpacing: -3.4, lineHeight: 1.02 }}>
            {/* Anyone can make any account's card, so the preview names the account, never "my". */}
            <div style={{ display: "flex", fontSize: ownerLineSize(art.card.username) }}>{`@${art.card.username}'s`}</div>
            <div style={{ display: "flex" }}>{art.card.source === "interests" ? "interests," : "X timeline,"}</div>
            <div style={{ display: "flex", color: MUTED }}>in stocks.</div>
          </div>
          <div style={{ display: "flex", marginTop: 22, fontSize: 24, color: "#474139" }}>
            {art.card.picks.map((pick) => `$${pick.ticker}`).join("  ")}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 19, color: MUTED }}>Make yours at oren.finance/card</div>
      </div>
      <div style={{ position: "absolute", right: 96, top: 38, display: "flex", transform: "rotate(4deg)" }}>
        <CardArt {...art} scale={1.04} />
      </div>
    </div>
  );
}

/** Download, 1080×1350: the card itself, big, on the meadow. */
function Portrait(art: Art) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", position: "relative", width: 1080, height: 1350, fontFamily: "Onest", background: `rgb(${MIST})` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
      <img alt="" height={1350} src={art.meadow} style={{ position: "absolute", top: 0, left: 0, objectFit: "cover" }} width={1080} />
      <div style={{ position: "absolute", top: 0, left: 0, width: 1080, height: 1350, display: "flex", backgroundImage: `linear-gradient(180deg, rgba(${MIST}, 0.15) 0%, rgba(${MIST}, 0.35) 60%, rgba(${MIST}, 0.9) 100%)` }} />
      <div style={{ display: "flex", marginTop: 96 }}>
        <CardArt {...art} scale={2} />
      </div>
      <div style={{ display: "flex", marginTop: 46, fontSize: 30, color: "#474139" }}>Make yours at oren.finance/card</div>
    </div>
  );
}

/**
 * Video overlays, 1080×1350 with transparency: a glow in the rarity's foil colours that
 * sits behind the card, and the caption that names the pull under it.
 */
export async function renderVideoOverlays(card: XCard) {
  const [loadedFonts, { mark }] = await Promise.all([loadFonts(), loadAssets()]);
  const rarity = cardRarity(card.id);
  const foil = RARITY_FOIL[rarity];
  const glow = new ImageResponse(
    <div style={{ display: "flex", width: 1080, height: 1350, backgroundImage: `radial-gradient(circle at 50% 46%, #ffffff 0%, ${foil.via} 24%, ${foil.from} 44%, rgba(255, 255, 255, 0) 74%)` }} />,
    { width: 1080, height: 1350 },
  );
  const caption = new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", width: 1080, height: CAPTION_HEIGHT, fontFamily: "Onest" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 1080, height: CAPTION_HEIGHT, paddingTop: 40, backgroundImage: `linear-gradient(180deg, rgba(${MIST}, 0) 0%, rgb(${MIST}) 28%, rgb(${MIST}) 100%)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 34, fontWeight: 600, letterSpacing: -0.8, color: INK }}>
          <div style={{ display: "flex", width: 16, height: 16, borderRadius: 999, backgroundImage: `linear-gradient(135deg, ${foil.from}, ${foil.via}, ${foil.to})`, boxShadow: `0 0 0 2px ${foil.to}` }} />
          {`Pulled ${withArticle(rarity)} · ${cardNumber(card.number)}`}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, fontSize: 24, color: MUTED }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
          <img alt="" height={24} src={mark} width={24} />
          Make yours at oren.finance/card
        </div>
      </div>
    </div>,
    { width: 1080, height: CAPTION_HEIGHT, fonts: loadedFonts },
  );
  const [glowPng, captionPng] = await Promise.all([glow.arrayBuffer(), caption.arrayBuffer()]);
  return { glow: glowPng, caption: captionPng, glowKey: rarity };
}

/** Satori renders share the web server's CPU with every page: two at a time, a short queue, then 503. */
const queued = renderQueue({ slots: 2, waiting: 24 });

/**
 * Finished images by the exact card drawn, so prefetches, shares and every viewer of a
 * link reuse one render; a changed card is a new key. Oldest out past 32 MB.
 */
const rendered = new Map<string, ArrayBuffer>();
let renderedBytes = 0;
const RENDER_CACHE_BYTES = 32 * 1024 * 1024;
/** Renders under way, so a burst for one cold image shares a single render. */
const rendering = new Map<string, Promise<ArrayBuffer>>();

/** Asks whether this caller may start a cold render; renders already cached or under way never ask. */
type AdmitCold = () => Admission;

function cachedRender(parts: unknown, render: () => Promise<ArrayBuffer>, admitCold?: AdmitCold): Promise<ArrayBuffer> {
  const key = createHash("sha256").update(JSON.stringify(parts)).digest("base64url");
  const hit = rendered.get(key);
  if (hit) {
    rendered.delete(key);
    rendered.set(key, hit);
    return Promise.resolve(hit);
  }
  let job = rendering.get(key);
  if (!job) {
    const admission = admitCold?.();
    if (admission && !admission.ok) return Promise.reject(new VisitorLimitError(admission.retryAfter));
    job = queued(render)
      .catch((error: unknown) => {
        // A render the full queue refused does not count against the caller.
        if (error instanceof RenderBusyError && admission?.ok) admission.refund();
        throw error;
      })
      .then((bytes) => {
        rendered.set(key, bytes);
        renderedBytes += bytes.byteLength;
        for (const [oldest, entry] of rendered) {
          if (renderedBytes <= RENDER_CACHE_BYTES) break;
          rendered.delete(oldest);
          renderedBytes -= entry.byteLength;
        }
        return bytes;
      })
      .finally(() => rendering.delete(key));
    rendering.set(key, job);
  }
  return job;
}

async function drawCard(card: XCard, format: "landscape" | "portrait" | "face"): Promise<ArrayBuffer> {
  const [loadedFonts, { meadow, mark }, avatar, ...logos] = await Promise.all([
    loadFonts(),
    loadAssets(),
    inlineImage(card.avatarUrl),
    ...card.picks.map((pick) => inlineImage(pick.logo)),
  ]);
  const art: Art = { card, rarity: cardRarity(card.id), avatar, logos, mark, meadow };
  // ImageResponse renders lazily as its body is read, so reading it here keeps the work inside the queue.
  if (format === "face") {
    return new ImageResponse(
      <div style={{ display: "flex", fontFamily: "Onest" }}><CardArt {...art} scale={3} shadow={false} /></div>,
      { width: CARD_W * 3, height: CARD_H * 3, fonts: loadedFonts },
    ).arrayBuffer();
  }
  const download = format === "portrait";
  return new ImageResponse(download ? <Portrait {...art} /> : <Landscape {...art} />, {
    width: download ? 1080 : 1200,
    height: download ? 1350 : 630,
    fonts: loadedFonts,
  }).arrayBuffer();
}

/** The card's face as a PNG, for the reveal video. Throws `RenderBusyError` when the queue is full. */
export function renderCardFace(card: XCard) {
  return cachedRender(["face", card], () => drawCard(card, "face"));
}

/**
 * The share image: the landscape link preview, or the portrait card to download. A full
 * queue answers 503 so the client or crawler retries; a caller past its cold-render quota
 * (`admitCold`) gets 429. Cached briefly at the CDN: a deleted
 * card's picture should stop being served within a minute or two.
 */
export async function renderCardImage(card: XCard, format: "landscape" | "portrait", admitCold?: AdmitCold): Promise<Response> {
  try {
    const bytes = await cachedRender([format, card], () => drawCard(card, format), admitCold);
    const fileName = `oren-card-${card.username.replace(/[^\w]/g, "") || "card"}.png`;
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=60",
        ...(format === "portrait" ? { "Content-Disposition": `attachment; filename="${fileName}"` } : {}),
      },
    });
  } catch (error) {
    if (error instanceof VisitorLimitError) {
      return new Response("Too many new images, try again later", { status: 429, headers: { "Retry-After": String(error.retryAfter), "Cache-Control": "no-store" } });
    }
    if (!(error instanceof RenderBusyError)) throw error;
    return new Response("Busy, try again shortly", { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  }
}
