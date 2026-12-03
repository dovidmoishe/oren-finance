import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactNode } from "react";
import { ImageResponse } from "next/og";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { fetchRemoteImage } from "@/lib/wrapped-fetch";
import type { Wrapped, WrappedPlay, WrappedStock } from "@/types/wrapped";
import {
  MONTHS,
  formatDay,
  formatPct,
  formatSignedUsd,
  formatSol,
  formatUsd,
  kindWords,
  personaCopy,
  possessive,
  scenesFor,
  shortName,
  type WrappedSceneKey,
  logoOf,
} from "@/lib/wrapped";

// Satori draws these images and only understands inline style objects, so this file is
// the one place Wrapped uses them. Shared images sit on grainy gradients (public/wrapped/
// grain); the in-app story keeps the paintings. components/wrapped/wrapped-card.tsx draws
// the same card with Tailwind; keep the two in step. Inter stands in for SF Pro, whose
// licence doesn't allow embedding it in images.

const INK = "#0c0a12";
const LILAC = "#c7bde7";
const GOLD = "#fdd793";
const ROSE = "#f4bfae";
const TEAL = "#9fe7de";
const DIM = "rgba(255, 255, 255, 0.72)";
const W = 1080;
const H = 1920;

type Grain = "lilac" | "gold" | "rose" | "teal" | "dusk" | "card";
type Font = { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: "normal" };
let fonts: Promise<Font[]> | undefined;
const grains = new Map<string, Promise<string>>();
let mark: Promise<string> | undefined;

function loadFonts() {
  const file = (subset: string, weight: number) =>
    readFile(join(process.cwd(), `node_modules/@fontsource/inter/files/inter-${subset}-${weight}-normal.woff`));
  fonts ??= Promise.all(
    ([400, 500, 600, 700] as const).flatMap((weight) =>
      ["latin", "latin-ext"].map(async (subset) => ({ name: "Inter", data: await file(subset, weight), weight, style: "normal" as const })),
    ),
  );
  return fonts;
}

function grain(name: Grain) {
  let cached = grains.get(name);
  if (!cached) {
    cached = readFile(join(process.cwd(), `public/wrapped/grain/grain-${name}.jpg`), "base64").then((data) => `data:image/jpeg;base64,${data}`);
    grains.set(name, cached);
  }
  return cached;
}

function loadMark() {
  mark ??= readFile(join(process.cwd(), "public/oren-mark.svg"), "base64").then((data) => `data:image/svg+xml;base64,${data}`);
  return mark;
}

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/svg+xml"]);

/**
 * Inlines a logo or avatar, from our own public folder or over https, so a slow host can't
 * break the render. Token logos come from on-chain metadata anyone can set, so remote reads
 * refuse redirects and private hosts, and stop at 600 KB.
 */
async function inlineImage(src: string | undefined): Promise<string | undefined> {
  if (!src) return undefined;
  try {
    if (src.startsWith("/") && !src.includes("..")) {
      const type = src.endsWith(".png") ? "image/png" : src.endsWith(".svg") ? "image/svg+xml" : /\.jpe?g$/.test(src) ? "image/jpeg" : "";
      if (!type) return undefined;
      return `data:${type};base64,${await readFile(join(process.cwd(), "public", src), "base64")}`;
    }
    const image = await fetchRemoteImage(src, IMAGE_TYPES);
    return image ? `data:${image.type};base64,${image.bytes.toString("base64")}` : undefined;
  } catch {
    return undefined;
  }
}

type Art = {
  wrapped: Wrapped;
  mark: string;
  avatar?: string;
  /** Inlined logos, keyed by ticker. */
  logos: Map<string, string | undefined>;
};

async function loadArt(wrapped: Wrapped): Promise<{ art: Art; fonts: Font[] }> {
  const stocks: WrappedStock[] = [...wrapped.stats.topStocks, ...wrapped.stats.holdings, ...(wrapped.amounts?.plays ?? [])];
  if (wrapped.stats.firstTrade) stocks.push(wrapped.stats.firstTrade);
  const unique = stocks.filter((stock, index) => stocks.findIndex((other) => other.ticker === stock.ticker) === index);
  const [loadedFonts, loadedMark, avatar, ...logos] = await Promise.all([loadFonts(), loadMark(), inlineImage(wrapped.avatarUrl), ...unique.map((stock) => inlineImage(logoOf(stock)))]);
  return {
    art: { wrapped, mark: loadedMark, avatar, logos: new Map(unique.map((stock, index) => [stock.ticker, logos[index]])) },
    fonts: loadedFonts,
  };
}

function Logo({ art, stock, size, ring = false }: { art: Art; stock: WrappedStock; size: number; ring?: boolean }) {
  const src = art.logos.get(stock.ticker);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: 999,
        overflow: "hidden",
        background: src ? "#fff" : "#f4f1fd",
        color: "#5d4b89",
        fontSize: size * 0.4,
        fontWeight: 600,
        flexShrink: 0,
        ...(ring ? { boxShadow: "0 0 0 6px rgba(255,255,255,0.22), 0 40px 90px rgba(0,0,0,0.45)" } : {}),
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
      {src ? <img alt="" height={size * (src.startsWith("data:image/svg") ? 0.72 : 1)} src={src} style={{ objectFit: "cover" }} width={size * (src.startsWith("data:image/svg") ? 0.72 : 1)} /> : stock.ticker.slice(0, 1)}
    </div>
  );
}

function Background({ src, width, height }: { src: string; width: number; height: number }) {
  return (
    <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width, height }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
      <img alt="" height={height} src={src} style={{ objectFit: "cover", objectPosition: "top" }} width={width} />
    </div>
  );
}

/**
 * The share card at `width` × 1.25 `width`: a grainy gradient, a big circle (their X
 * picture, or their number one), and the kind of trader they are. Same layout as WrappedCard.
 */
function CardArt({ art, src, width }: { art: Art; src: string; width: number }) {
  const { wrapped } = art;
  const { stats } = wrapped;
  const u = width / 100;
  const height = width * 1.25;
  const persona = personaCopy(stats);
  const words = kindWords(stats.kind);
  const top = stats.topStocks[0];
  const cells: Array<[string, string]> = [
    ["Trades", stats.trades.toLocaleString("en-US")],
    wrapped.ranks?.tradesTopPct != null ? ["Rank", `Top ${wrapped.ranks.tradesTopPct}%`] : [words.label, String(stats.stocks)],
    ...(top ? [["Number one", top.ticker] as [string, string]] : []),
  ];
  return (
    <div style={{ display: "flex", position: "relative", width, height, borderRadius: 6 * u, overflow: "hidden", background: INK, color: "#fff", fontFamily: "Inter" }}>
      <Background height={height} src={src} width={width} />
      <div style={{ display: "flex", flexDirection: "column", position: "relative", width, height, padding: 7 * u }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 3.2 * u, fontWeight: 600 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 1.8 * u }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
            <img alt="" height={5.4 * u} src={art.mark} width={5.4 * u} />
            {`${stats.year} Wrapped`}
          </div>
          <div style={{ display: "flex", color: DIM, fontWeight: 500 }}>{`${words.label} · No. ${String(wrapped.number).padStart(4, "0")}`}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4 * u, marginTop: 9 * u }}>
          {art.avatar ? (
            <div style={{ display: "flex", width: 34 * u, height: 34 * u, borderRadius: 999, overflow: "hidden", boxShadow: "0 0 0 6px rgba(255,255,255,0.22)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
              <img alt="" height={34 * u} src={art.avatar} style={{ objectFit: "cover" }} width={34 * u} />
            </div>
          ) : top ? (
            <Logo art={art} ring size={34 * u} stock={top} />
          ) : null}
          <div style={{ display: "flex", flexDirection: "column", fontSize: 4 * u, color: DIM }}>
            <div style={{ display: "flex", color: "#fff", fontWeight: 600, fontSize: 4.6 * u }}>{shortName(wrapped)}</div>
            <div style={{ display: "flex", marginTop: 0.8 * u }}>{wrapped.walletShort}</div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
          <div style={{ display: "flex", fontSize: 3 * u, fontWeight: 600, letterSpacing: 0.4 * u, textTransform: "uppercase", color: DIM }}>Trader type</div>
          <div style={{ display: "flex", marginTop: 1.6 * u, fontSize: 11 * u, fontWeight: 700, lineHeight: 0.95, letterSpacing: -0.045 * 11 * u }}>{persona.title}</div>
          <div style={{ display: "flex", marginTop: 5 * u, paddingTop: 4 * u, borderTop: "2px solid rgba(255,255,255,0.55)", gap: 7 * u }}>
            {cells.map(([label, value]) => (
              <div key={label} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 2.6 * u, fontWeight: 600, letterSpacing: 0.3 * u, textTransform: "uppercase", color: DIM }}>{label}</div>
                <div style={{ display: "flex", marginTop: 1 * u, fontSize: 6.4 * u, fontWeight: 700, letterSpacing: -0.2 * u }}>{value}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** One 1080 × 1920 story image on a grainy gradient, with the Oren footer. */
function Frame({ art, src, children }: { art: Art; src: string; children: ReactNode }) {
  const { stats } = art.wrapped;
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: H, background: INK, color: "#fff", fontFamily: "Inter" }}>
      <Background height={H} src={src} width={W} />
      <div style={{ display: "flex", position: "absolute", top: 96, left: 0, right: 0, justifyContent: "center", fontSize: 32, fontWeight: 600, letterSpacing: -0.5, color: DIM }}>
        {`My ${stats.year} in ${kindWords(stats.kind).market}`}
      </div>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", position: "relative", width: W, height: H, padding: "0 104px 290px" }}>{children}</div>
      <div style={{ display: "flex", position: "absolute", bottom: 80, left: 96, right: 96, alignItems: "center", justifyContent: "space-between", paddingTop: 36, borderTop: "1px solid rgba(255,255,255,0.18)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
        <img alt="" height={64} src={art.mark} width={64} />
        <div style={{ display: "flex", fontSize: 38, fontWeight: 700, letterSpacing: 1, color: DIM }}>OREN.FINANCE/WRAPPED</div>
      </div>
    </div>
  );
}

const kicker = (color: string) => ({ display: "flex", fontSize: 26, fontWeight: 600, letterSpacing: 3, textTransform: "uppercase" as const, color });
const sub = { display: "flex", fontSize: 36, fontWeight: 500, lineHeight: 1.3, letterSpacing: -0.5, color: DIM } as const;
/** Giant type up to `max`, shrunk when `text` is given so it stays on one line of the 888px column. */
const giant = (max: number, text?: string) => {
  const size = text ? Math.min(max, Math.floor(888 / (text.length * 0.6))) : max;
  return { display: "flex", fontSize: size, fontWeight: 700, lineHeight: 0.84, letterSpacing: -size * 0.055 } as const;
};

const PLAY_TITLE: Record<WrappedPlay["play"], string> = { degen: "Biggest degen play", best_call: "Best call of the year", investment: "Best long hold", worst: "The one that got away" };

/** A small label, the one big thing, and at most one short line under it. */
function Hero({ label, color, big, size, line, children }: { label: string; color: string; big: string; size: number; line?: string; children?: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {children ? <div style={{ display: "flex", marginBottom: 72 }}>{children}</div> : null}
      <div style={kicker(color)}>{label}</div>
      <div style={{ ...giant(size, big), marginTop: 28 }}>{big}</div>
      {line ? <div style={{ ...sub, marginTop: 36, maxWidth: 820 }}>{line}</div> : null}
    </div>
  );
}

async function sceneArt(art: Art, key: WrappedSceneKey): Promise<ReactNode> {
  const { wrapped } = art;
  const { stats } = wrapped;
  const amounts = wrapped.amounts;
  const words = kindWords(stats.kind);
  const persona = personaCopy(stats);
  const top = stats.topStocks[0];
  const crypto = stats.kind === "crypto";
  switch (key) {
    case "intro":
      return (
        <Frame art={art} src={await grain("dusk")}>
          <Hero big={String(stats.year)} color={LILAC} label="Oren Wrapped" line={`${possessive(shortName(wrapped))} year in ${words.market}.`} size={250} />
        </Frame>
      );
    case "first": {
      const first = stats.firstTrade!;
      return (
        <Frame art={art} src={await grain("rose")}>
          <Hero big={formatDay(first.at)} color={ROSE} label={`First ${first.side}`} line={first.name} size={130}>
            <Logo art={art} ring size={170} stock={first} />
          </Hero>
        </Frame>
      );
    }
    case "trades":
      return (
        <Frame art={art} src={await grain("gold")}>
          <Hero big={stats.trades.toLocaleString("en-US")} color={GOLD} label="Trades" line="trades this year." size={250} />
        </Frame>
      );
    case "range": {
      const logos = [...stats.topStocks, ...stats.holdings].filter((stock, index, all) => all.findIndex((other) => other.ticker === stock.ticker) === index).slice(0, 4);
      return (
        <Frame art={art} src={await grain(crypto ? "teal" : "lilac")}>
          <Hero big={String(stats.stocks)} color={crypto ? TEAL : LILAC} label="Range" line={`different ${stats.stocks === 1 ? words.one : words.many}.`} size={250}>
            <div style={{ display: "flex", gap: 18 }}>
              {logos.map((stock) => (
                <Logo art={art} key={stock.ticker} size={96} stock={stock} />
              ))}
            </div>
          </Hero>
        </Frame>
      );
    }
    case "top":
      return (
        <Frame art={art} src={await grain("gold")}>
          <Hero big={top!.name} color={GOLD} label="Number one" line={`${top!.trades} trades`} size={130}>
            <Logo art={art} ring size={190} stock={top!} />
          </Hero>
        </Frame>
      );
    case "month": {
      const busiest = stats.busiestMonth!;
      return (
        <Frame art={art} src={await grain("gold")}>
          <Hero big={MONTHS[busiest.month - 1]} color={GOLD} label="Busiest month" line={`${busiest.trades} trades`} size={170}>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 14, height: 260, width: 820 }}>
              {MONTHS.map((name, index) => (
                <div key={name} style={{ display: "flex", flex: 1, height: index + 1 === busiest.month ? 260 : 52, borderRadius: 999, background: index + 1 === busiest.month ? `linear-gradient(180deg, #fff6e2, ${GOLD})` : "rgba(255,255,255,0.16)" }} />
              ))}
            </div>
          </Hero>
        </Frame>
      );
    }
    case "clock": {
      const night = stats.nightShare >= stats.weekendShare;
      const share = night ? stats.nightShare : stats.weekendShare;
      return (
        <Frame art={art} src={await grain("teal")}>
          <Hero big={`${Math.round(share * 100)}%`} color={TEAL} label={night ? "After midnight" : "On weekends"} line={night ? "of my trades, after midnight." : "of my trades, on a weekend."} size={250} />
        </Frame>
      );
    }
    case "fees": {
      const fees = stats.fees!;
      return (
        <Frame art={art} src={await grain("teal")}>
          <Hero big={formatSol(fees.sol)} color={TEAL} label="Network fees" line={`across ${fees.transactions.toLocaleString("en-US")} transactions`} size={200} />
        </Frame>
      );
    }
    case "volume":
      return (
        <Frame art={art} src={await grain("gold")}>
          <Hero big={formatUsd(amounts!.volumeUsd!)} color={GOLD} label="Volume" line={`traded in ${words.market}.`} size={190} />
        </Frame>
      );
    case "pnl": {
      const pnl = amounts!.pnl!;
      const up = pnl.totalUsd >= 0;
      return (
        <Frame art={art} src={await grain(up ? "gold" : "rose")}>
          <Hero big={formatSignedUsd(pnl.totalUsd)} color={up ? GOLD : ROSE} label="Profit and loss" line={pnl.returnPct != null && pnl.costUsd > 0 ? `${formatPct(pnl.returnPct)} on ${formatUsd(pnl.costUsd)} put in` : undefined} size={190} />
        </Frame>
      );
    }
    case "plays": {
      const order = ["degen", "best_call", "investment", "worst"] as const;
      const lead = [...amounts!.plays!].sort((a, b) => order.indexOf(a.play) - order.indexOf(b.play))[0];
      return (
        <Frame art={art} src={await grain("rose")}>
          <Hero big={formatPct(lead.returnPct)} color={ROSE} label={PLAY_TITLE[lead.play]} line={`$${lead.ticker}`} size={210}>
            <Logo art={art} ring size={190} stock={lead} />
          </Hero>
        </Frame>
      );
    }
    case "rank": {
      const ranks = wrapped.ranks!;
      const byTrades = ranks.tradesTopPct != null;
      const pct = byTrades ? ranks.tradesTopPct : ranks.topAssetTopPct;
      return (
        <Frame art={art} src={await grain("lilac")}>
          <Hero big={`Top ${pct}%`} color={LILAC} label={byTrades ? "Oren traders" : `${top?.name} traders`} line={byTrades ? "by number of trades." : `of ${ranks.topAssetFans.toLocaleString("en-US")} fans.`} size={200} />
        </Frame>
      );
    }
    case "persona":
      return (
        <Frame art={art} src={await grain("dusk")}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={kicker(LILAC)}>Trader type</div>
            <div style={{ ...giant(150), marginTop: 28, flexWrap: "wrap", maxWidth: 820 }}>{persona.title}</div>
          </div>
        </Frame>
      );
    case "card":
      return (
        <Frame art={art} src={await grain("card")}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 40 }}>
            <CardArt art={art} src={await grain(crypto ? "teal" : "dusk")} width={820} />
          </div>
        </Frame>
      );
  }
}

// Short, so a card that stops sharing amounts or is deleted drops out of caches quickly.
const CACHE = { "Cache-Control": "public, max-age=60, s-maxage=120" };

/**
 * The rendered art as a JPEG. Satori only draws PNGs, and a full-bleed painting makes a
 * PNG about 3 MB; as a JPEG it's a tenth of that, which is what a phone on a slow network
 * can actually download and share. Falls back to the PNG if encoding fails.
 */
async function encode(image: ImageResponse): Promise<Rendered> {
  const png = Buffer.from(await image.arrayBuffer());
  try {
    return { type: "image/jpeg", bytes: await sharp(png).jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer() };
  } catch {
    return { type: "image/png", bytes: png };
  }
}

type Rendered = { type: string; bytes: Buffer };

function respond({ type, bytes }: Rendered, headers: Record<string, string>) {
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": type, ...headers } });
}

/**
 * Rendered images by what went into them. A render takes seconds on a small server, and
 * the same scene is asked for again and again (prefetch, share, every viewer). The key is
 * a hash of the exact data drawn, so any change (a rebuild, shared amounts, a switch of
 * kind) is a new key and a cached image can't go stale. Oldest out past 48 MB.
 */
const rendered = new Map<string, Rendered>();
let renderedBytes = 0;
const RENDER_CACHE_BYTES = 48 * 1024 * 1024;

async function cachedRender(parts: unknown, render: () => Promise<Rendered>): Promise<Rendered> {
  const key = createHash("sha256").update(JSON.stringify(parts)).digest("base64url");
  const hit = rendered.get(key);
  if (hit) {
    // Most recently used goes last, so eviction takes the stalest.
    rendered.delete(key);
    rendered.set(key, hit);
    return hit;
  }
  const image = await render();
  rendered.set(key, image);
  renderedBytes += image.bytes.byteLength;
  for (const [oldest, entry] of rendered) {
    if (renderedBytes <= RENDER_CACHE_BYTES) break;
    rendered.delete(oldest);
    renderedBytes -= entry.bytes.byteLength;
  }
  return image;
}

/**
 * One scene as a 1080 × 1920 JPEG, the shape of a story on X, Instagram or TikTok.
 * `private` images (the owner's own figures) are never cached.
 */
export async function renderWrappedScene(wrapped: Wrapped, key: WrappedSceneKey, options: { private?: boolean } = {}) {
  if (!scenesFor(wrapped.stats, wrapped.amounts, wrapped.ranks).includes(key)) return null;
  const image = await cachedRender(["scene", key, wrapped], async () => {
    const { art, fonts: loadedFonts } = await loadArt(wrapped);
    return encode(new ImageResponse(<>{await sceneArt(art, key)}</>, { width: W, height: H, fonts: loadedFonts }));
  });
  return respond(image, options.private ? { "Cache-Control": "private, no-store" } : CACHE);
}

/** The link preview (1200 × 630). */
export async function renderWrappedImage(wrapped: Wrapped) {
  return respond(await cachedRender(["preview", wrapped], () => drawWrappedImage(wrapped)), CACHE);
}

async function drawWrappedImage(wrapped: Wrapped): Promise<Rendered> {
  const { art, fonts: loadedFonts } = await loadArt(wrapped);
  const { stats } = wrapped;
  const cardSrc = await grain(stats.kind === "crypto" ? "teal" : "dusk");
  const persona = personaCopy(stats);
  const [brand, ground] = await Promise.all([loadBrandFonts(), valley()]);
  const titleSize = persona.title.length > 18 ? 68 : 84;
  return encode(new ImageResponse(
    <BrandGround ground={ground} mark={art.mark}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 30, color: BRAND_MUTED, letterSpacing: -0.6 }}>{`${possessive(shortName(wrapped))} ${stats.year} in ${kindWords(stats.kind).market}`}</div>
        <div style={{ display: "flex", flexWrap: "wrap", marginTop: 14, maxWidth: 560, fontSize: titleSize, fontWeight: 500, lineHeight: 1.02, letterSpacing: -titleSize * 0.05, color: BRAND_INK }}>{persona.title}</div>
      </div>
      <div style={{ display: "flex", position: "absolute", right: 86, top: 70, transform: "rotate(4deg)", borderRadius: 26, boxShadow: "0 40px 80px rgba(40,30,20,0.35)" }}>
        <CardArt art={art} src={cardSrc} width={392} />
      </div>
    </BrandGround>,
    { width: 1200, height: 630, fonts: [...loadedFonts, ...brand] },
  ));
}

// The link previews wear the site's look: warm white over the painted valley, ink type in
// Onest with a muted second line. The share images stay on their grain.
const BRAND_INK = "#111110";
const BRAND_MUTED = "#8a8378";
const BRAND_GROUND = "251, 248, 243";
let brandFonts: Promise<Font[]> | undefined;
let valleyGround: Promise<string> | undefined;

function loadBrandFonts() {
  const file = (weight: number) => readFile(join(process.cwd(), `node_modules/@fontsource/onest/files/onest-latin-${weight}-normal.woff`));
  brandFonts ??= Promise.all(([400, 500] as const).map(async (weight) => ({ name: "Onest", data: await file(weight), weight, style: "normal" as const })));
  return brandFonts;
}

function valley() {
  valleyGround ??= readFile(join(process.cwd(), "public/wrapped/scenes/wide/persona.jpg"), "base64").then((data) => `data:image/jpeg;base64,${data}`);
  return valleyGround;
}

/** The 1200 × 630 ground: the valley painting, fading to warm white on the left, with the Oren mark. */
function BrandGround({ ground, mark: logo, children }: { ground: string; mark: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", position: "relative", width: 1200, height: 630, background: `rgb(${BRAND_GROUND})`, fontFamily: "Onest" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
      <img alt="" height={630} src={ground} style={{ position: "absolute", top: 0, left: 0, objectFit: "cover", objectPosition: "70% 50%" }} width={1200} />
      <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: 1200, height: 630, backgroundImage: `linear-gradient(90deg, rgba(${BRAND_GROUND},0.97) 0%, rgba(${BRAND_GROUND},0.86) 42%, rgba(${BRAND_GROUND},0.1) 78%)` }} />
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative", width: 1200, height: 630, padding: "60px 76px 76px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 26, fontWeight: 500, letterSpacing: 4, color: BRAND_INK }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
          <img alt="" height={38} src={logo} width={38} />
          OREN
        </div>
        {children}
      </div>
    </div>
  );
}

let examples: Promise<string[]> | undefined;

/** The landing's example share images, for the link preview. */
function loadExamples() {
  examples ??= Promise.all(
    ["top", "card", "persona"].map((name) => readFile(join(process.cwd(), `public/wrapped/examples/${name}.jpg`), "base64").then((data) => `data:image/jpeg;base64,${data}`)),
  );
  return examples;
}

/** The /wrapped link preview (1200 × 630): the headline, and three share images without gain figures, held like a hand of cards. */
export async function renderWrappedLandingImage() {
  return respond(await cachedRender(["landing"], drawLandingImage), { "Cache-Control": "public, max-age=3600, s-maxage=86400" });
}

async function drawLandingImage(): Promise<Rendered> {
  const [brand, loadedMark, ground, [top, card, persona]] = await Promise.all([loadBrandFonts(), loadMark(), valley(), loadExamples()]);
  const story = (src: string, style: Record<string, string | number>) => (
    <div style={{ display: "flex", position: "absolute", width: 220, height: 391, borderRadius: 20, overflow: "hidden", boxShadow: "0 30px 60px rgba(40,30,20,0.35)", ...style }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
      <img alt="" height={391} src={src} width={220} />
    </div>
  );
  return encode(new ImageResponse(
    <BrandGround ground={ground} mark={loadedMark}>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 80, fontWeight: 500, lineHeight: 1, letterSpacing: -4.2 }}>
        <div style={{ display: "flex", color: BRAND_INK }}>Your year</div>
        <div style={{ display: "flex", color: BRAND_INK }}>in trading,</div>
        <div style={{ display: "flex", color: BRAND_MUTED }}>wrapped.</div>
      </div>
      {story(top, { right: 300, top: 150, transform: "rotate(-10deg)" })}
      {story(persona, { right: 50, top: 150, transform: "rotate(10deg)" })}
      {story(card, { right: 172, top: 110 })}
    </BrandGround>,
    { width: 1200, height: 630, fonts: brand },
  ));
}

/** The video's scenes, in order: the opening, the drop on the trade count, the number one, the persona and the card. */
export async function renderWrappedFrames(wrapped: Wrapped): Promise<ArrayBuffer[]> {
  const { art, fonts: loadedFonts } = await loadArt(wrapped);
  const available = scenesFor(wrapped.stats, wrapped.amounts, wrapped.ranks);
  const keys = (["intro", "trades", "top", "rank", "persona", "card"] as const).filter((key) => available.includes(key));
  return Promise.all(keys.map(async (key) => new ImageResponse(<>{await sceneArt(art, key)}</>, { width: W, height: H, fonts: loadedFonts }).arrayBuffer()));
}
