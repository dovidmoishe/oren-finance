import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { XCard, XCardPick } from "@/types/x-card";
import { cardNumber, cardRarity, displayName, RARITY_FOIL, withArticle, type Rarity } from "@/lib/x-card";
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

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/svg+xml"]);

/** Inlines a remote picture so a slow or odd host can't break the render. */
async function inlineImage(url: string | undefined): Promise<string | undefined> {
  if (!url?.startsWith("https://")) return undefined;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3_000) });
    const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    if (!response.ok || !IMAGE_TYPES.has(type)) return undefined;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 600_000) return undefined;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return undefined;
  }
}

// The bundled font covers Latin scripts. Other names fall back to the @handle.
const LATIN_TEXT = /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+$/u;

function cardName(card: XCard) {
  const name = displayName(card).replace(/\p{Extended_Pictographic}|️|‍/gu, "").trim();
  const safe = name && LATIN_TEXT.test(name) ? name : `@${card.username}`;
  return safe.length > 24 ? `${safe.slice(0, 23).trimEnd()}…` : safe;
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
          {pick.ticker}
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

        <div style={{ display: "flex", position: "relative", marginTop: u(8), width: u(windowW), height: u(220), borderRadius: u(16), overflow: "hidden", background: "#2a221a" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
          <img alt="" height={u(220)} src={avatar ?? meadow} style={{ position: "absolute", top: 0, left: 0, objectFit: "cover" }} width={u(windowW)} />
          {avatar ? null : (
            <div style={{ position: "absolute", top: 0, left: 0, width: u(windowW), height: u(220), display: "flex", alignItems: "center", justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
              <img alt="" height={u(116)} src={mark} width={u(116)} />
            </div>
          )}
          <div style={{ position: "absolute", left: 0, bottom: 0, width: u(windowW), height: u(90), display: "flex", backgroundImage: "linear-gradient(0deg, rgba(21, 17, 13, 0.55), rgba(21, 17, 13, 0))" }} />
          <div style={{ position: "absolute", top: 0, left: 0, width: u(windowW), display: "flex", justifyContent: "center" }}>
            <div style={{ display: "flex", padding: `${u(3)}px ${u(16)}px ${u(5)}px`, borderRadius: `0 0 ${u(12)}px ${u(12)}px`, backgroundImage: foil(rarity), color: colors.ink, fontSize: u(11.5), fontWeight: 600 }}>
              {rarity}
            </div>
          </div>
          <div style={{ position: "absolute", left: 0, bottom: 0, width: u(windowW), display: "flex", justifyContent: "center" }}>
            <div style={{ display: "flex", padding: `${u(6)}px ${u(16)}px ${u(3)}px`, borderRadius: `${u(14)}px ${u(14)}px 0 0`, background: INK, fontSize: u(13), fontWeight: 600 }}>
              {`@${card.username}`}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: u(11), padding: `0 ${u(2)}px` }}>
          <div style={{ display: "flex", fontSize: u(22), fontWeight: 600, letterSpacing: -u(0.6), lineHeight: 1.15 }}>{cardName(card)}</div>
          {card.label ? (
            <div style={{ display: "flex", alignItems: "center", gap: u(6), marginTop: u(3), fontSize: u(12.5), color: "#c9c1b5" }}>
              <div style={{ display: "flex", width: u(6), height: u(6), borderRadius: 999, backgroundImage: foil(rarity) }} />
              {card.label}
            </div>
          ) : null}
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
            <div style={{ display: "flex" }}>My X timeline,</div>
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
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 1080, height: CAPTION_HEIGHT, paddingTop: 40, backgroundImage: `linear-gradient(180deg, rgba(${MIST}, 0) 0%, rgba(${MIST}, 0.94) 26%, rgb(${MIST}) 100%)` }}>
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

export async function renderCardImage(card: XCard, format: "landscape" | "portrait" | "face") {
  const [loadedFonts, { meadow, mark }, avatar, ...logos] = await Promise.all([
    loadFonts(),
    loadAssets(),
    inlineImage(card.avatarUrl),
    ...card.picks.map((pick) => inlineImage(pick.logo)),
  ]);
  const art: Art = { card, rarity: cardRarity(card.id), avatar, logos, mark, meadow };
  if (format === "face") {
    return new ImageResponse(
      <div style={{ display: "flex", fontFamily: "Onest" }}><CardArt {...art} scale={3} shadow={false} /></div>,
      { width: CARD_W * 3, height: CARD_H * 3, fonts: loadedFonts },
    );
  }
  const download = format === "portrait";
  const fileName = `oren-card-${card.username.replace(/[^\w]/g, "") || "card"}.png`;
  return new ImageResponse(download ? <Portrait {...art} /> : <Landscape {...art} />, {
    width: download ? 1080 : 1200,
    height: download ? 1350 : 630,
    fonts: loadedFonts,
    headers: {
      "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      ...(download ? { "Content-Disposition": `attachment; filename="${fileName}"` } : {}),
    },
  });
}
