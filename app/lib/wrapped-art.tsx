import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactNode } from "react";
import { createHash } from "node:crypto";
import satori from "satori";
import { RenderBusyError, renderQueue } from "./render-queue";
import sharp from "sharp";
import { fetchRemoteImage } from "@/lib/wrapped-fetch";
import type { Wrapped, WrappedPlay, WrappedStock } from "@/types/wrapped";
import {
  MONTHS,
  formatDay,
  formatPct,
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
import { PERSONA_GLYPH, WEEKDAY_LETTERS, clockMode, crowd, feeDots, galaxy, gridColumns, monthBars } from "@/lib/wrapped-viz";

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

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp", "image/avif"]);
/** Types Satori can't draw: most Jupiter token icons are WebP. They're turned into PNG first. */
const CONVERT_TYPES = new Set(["image/webp", "image/avif"]);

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
    if (!image) return undefined;
    if (CONVERT_TYPES.has(image.type)) {
      // Logos are drawn at most 620 px wide; bigger is wasted work for the renderer.
      const png = await sharp(image.bytes, { limitInputPixels: 4096 * 4096 }).resize(640, 640, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
      return `data:image/png;base64,${png.toString("base64")}`;
    }
    return `data:${image.type};base64,${image.bytes.toString("base64")}`;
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

/** Where the data art sits: the top of the frame, above the words. */
const TOP_Y = 190;
const TOP_H = 880;

/** One 1080 × 1920 story image on a grainy gradient, with the Oren footer and data art up top. */
function Frame({ art, src, top, children }: { art: Art; src: string; top?: ReactNode; children: ReactNode }) {
  const { stats } = art.wrapped;
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: H, background: INK, color: "#fff", fontFamily: "Inter" }}>
      <Background height={H} src={src} width={W} />
      {top ? <div style={{ display: "flex", position: "absolute", top: TOP_Y, left: 0, width: W, height: TOP_H }}>{top}</div> : null}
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

/** `#rrggbb` at an alpha, for gradients. */
function tint(hex: string, alpha: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function Glow({ color, x, y, size, strength = 0.5 }: { color: string; x: number; y: number; size: number; strength?: number }) {
  return <div style={{ display: "flex", position: "absolute", left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: 999, backgroundImage: `radial-gradient(circle, ${tint(color, strength)} 0%, ${tint(color, 0)} 62%)` }} />;
}

/** A small legend line under the art: coloured dots and what they count. */
function Legend({ items, note }: { items: Array<[string, string]>; note?: string }) {
  return (
    <div style={{ display: "flex", position: "absolute", left: 104, bottom: 0, alignItems: "center", gap: 38, fontSize: 30, fontWeight: 600, color: DIM }}>
      {items.map(([color, label]) => (
        <div key={label} style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ display: "flex", width: 22, height: 22, borderRadius: 999, background: color }} />
          {label}
        </div>
      ))}
      {note ? <div style={{ display: "flex", color: "rgba(255,255,255,0.45)" }}>{note}</div> : null}
    </div>
  );
}

/** A logo, huge and cropped by the right edge, glowing; a faint word on the left. */
function BigLogo({ art, stock, color, word }: { art: Art; stock: WrappedStock; color: string; word?: string }) {
  const size = 620;
  const left = W - 460;
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <Glow color={color} size={1150} strength={0.55} x={left + size / 2} y={30 + size / 2} />
      {word ? <div style={{ display: "flex", position: "absolute", left: 96, top: 680, fontSize: 170, fontWeight: 700, letterSpacing: -8, color: "rgba(255,255,255,0.16)" }}>{word}</div> : null}
      <div style={{ display: "flex", position: "absolute", left, top: 30 }}>
        <Logo art={art} ring size={size} stock={stock} />
      </div>
    </div>
  );
}

/** Up to three logos, large and overlapping, the first on top. */
function Cluster({ art, stocks, color }: { art: Art; stocks: WrappedStock[]; color: string }) {
  const unique = stocks.filter((stock, index) => stocks.findIndex((other) => other.ticker === stock.ticker) === index).slice(0, 3);
  if (!unique.length) return null;
  const spots = [
    { x: 540, y: 330, size: 460 },
    { x: 290, y: 520, size: 340 },
    { x: 800, y: 560, size: 300 },
  ];
  const placed = unique.map((stock, index) => ({ stock, ...spots[index] }));
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <Glow color={color} size={1100} x={540} y={420} />
      {[...placed].reverse().map(({ stock, x, y, size }) => (
        <div key={stock.ticker} style={{ display: "flex", position: "absolute", left: x - size / 2, top: y - size / 2 }}>
          <Logo art={art} ring size={size} stock={stock} />
        </div>
      ))}
    </div>
  );
}

/** One dot per trade, buys gold and sells white. */
function TradesArt({ art }: { art: Art }) {
  const { stats } = art.wrapped;
  const { dots, perDot } = galaxy(stats, art.wrapped.id);
  const radius = 370;
  const circles = (glow: boolean) =>
    dots.map((dot, index) => (
      <circle cx={540 + dot.x * radius} cy={390 + dot.y * radius} fill={dot.buy ? GOLD : "#ffffff"} fillOpacity={dot.buy ? 0.95 : 0.6} key={`${glow ? "g" : "d"}${index}`} r={Math.max(3, dot.r * radius) * (glow ? 1.8 : 1)} />
    ));
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <svg height={800} viewBox={`0 0 ${W} 800`} width={W}>
        <g opacity={0.18}>{circles(true)}</g>
        {circles(false)}
      </svg>
      <Legend
        items={[
          [GOLD, `${stats.buys.toLocaleString("en-US")} ${stats.buys === 1 ? "buy" : "buys"}`],
          ["rgba(255,255,255,0.7)", `${stats.sells.toLocaleString("en-US")} ${stats.sells === 1 ? "sell" : "sells"}`],
        ]}
        note={perDot > 1 ? `1 dot = ${perDot} trades` : undefined}
      />
    </div>
  );
}

/** The logos traded, on two rings around the number one. */
function RangeArt({ art, color }: { art: Art; color: string }) {
  const { stats } = art.wrapped;
  const all = [...stats.topStocks, ...stats.holdings];
  const unique = all.filter((stock, index) => all.findIndex((other) => other.ticker === stock.ticker) === index).slice(0, 7);
  if (!unique.length) return null;
  const [center, ...around] = unique;
  const cx = 540;
  const cy = 430;
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <Glow color={color} size={1000} x={cx} y={cy} />
      <div style={{ display: "flex", position: "absolute", left: cx - 340, top: cy - 340, width: 680, height: 680, borderRadius: 999, border: "2px solid rgba(255,255,255,0.14)" }} />
      <div style={{ display: "flex", position: "absolute", left: cx - 200, top: cy - 200, width: 400, height: 400, borderRadius: 999, border: "2px solid rgba(255,255,255,0.09)" }} />
      {around.map((stock, index) => {
        const angle = (index / around.length) * Math.PI * 2 - Math.PI / 2 + 0.4;
        const size = 170;
        return (
          <div key={stock.ticker} style={{ display: "flex", position: "absolute", left: cx + Math.cos(angle) * 340 - size / 2, top: cy + Math.sin(angle) * 340 - size / 2 }}>
            <Logo art={art} ring size={size} stock={stock} />
          </div>
        );
      })}
      <div style={{ display: "flex", position: "absolute", left: cx - 140, top: cy - 140 }}>
        <Logo art={art} ring size={280} stock={center} />
      </div>
    </div>
  );
}

/** Twelve months, the busiest lit with its count. */
function MonthArt({ art }: { art: Art }) {
  const bars = monthBars(art.wrapped.stats);
  return (
    <div style={{ display: "flex", position: "absolute", left: 104, right: 104, bottom: 0, height: TOP_H - 40, alignItems: "flex-end", gap: 18 }}>
      {bars.map((bar, index) => (
        <div key={MONTHS[index]} style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 18 }}>
          {bar.lit && bar.count != null ? <div style={{ display: "flex", fontSize: 36, fontWeight: 700, color: GOLD }}>{String(bar.count)}</div> : null}
          <div
            style={{
              display: "flex",
              width: "100%",
              height: Math.max(14, Math.round(bar.height * 640)),
              borderRadius: 999,
              ...(bar.lit ? { backgroundImage: `linear-gradient(180deg, #fff6e2, ${GOLD})`, boxShadow: `0 0 80px ${tint(GOLD, 0.55)}` } : { background: "rgba(255,255,255,0.17)" }),
            }}
          />
          <div style={{ display: "flex", fontSize: 26, fontWeight: 600, color: bar.lit ? "#fff" : "rgba(255,255,255,0.45)" }}>{MONTHS[index].slice(0, 1)}</div>
        </div>
      ))}
    </div>
  );
}

/** Bars for each day of the week, the weekend lit. */
function WeekArt({ weekly }: { weekly: number[] }) {
  const max = Math.max(1, ...weekly);
  return (
    <div style={{ display: "flex", position: "absolute", left: 140, right: 140, bottom: 0, height: TOP_H - 60, alignItems: "flex-end", gap: 30 }}>
      {weekly.map((count, index) => {
        const lit = index >= 5;
        return (
          <div key={index} style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 18 }}>
            {lit ? <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: TEAL }}>{String(count)}</div> : null}
            <div style={{ display: "flex", width: "100%", height: Math.max(16, Math.round((count / max) * 620)), borderRadius: 999, ...(lit ? { backgroundImage: `linear-gradient(180deg, #e8fffb, ${TEAL})`, boxShadow: `0 0 80px ${tint(TEAL, 0.5)}` } : { background: "rgba(255,255,255,0.17)" }) }} />
            <div style={{ display: "flex", fontSize: 28, fontWeight: 600, color: lit ? "#fff" : "rgba(255,255,255,0.45)" }}>{WEEKDAY_LETTERS[index]}</div>
          </div>
        );
      })}
    </div>
  );
}

/** A 24-hour dial: a bar per hour, the hours after midnight lit. */
function DialArt({ hourly }: { hourly: number[] }) {
  const max = Math.max(1, ...hourly);
  const cx = 540;
  const cy = 420;
  const radius = 360;
  const at = (hour: number, r: number) => {
    const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
  };
  const arcEnd = at(6, radius);
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <Glow color={TEAL} size={900} strength={0.3} x={cx} y={cy} />
      <svg height={TOP_H} viewBox={`0 0 ${W} ${TOP_H}`} width={W}>
        <circle cx={cx} cy={cy} fill="none" r={radius} stroke="rgba(255,255,255,0.13)" strokeWidth={3} />
        <path d={`M ${cx} ${cy - radius} A ${radius} ${radius} 0 0 1 ${arcEnd.x} ${arcEnd.y}`} fill="none" stroke={TEAL} strokeLinecap="round" strokeWidth={10} />
        {hourly.map((count, hour) => {
          const outer = at(hour + 0.5, radius - 40);
          const inner = at(hour + 0.5, radius - 40 - 18 - (count / max) * 210);
          return <line key={hour} stroke={hour < 6 ? TEAL : "rgba(255,255,255,0.32)"} strokeLinecap="round" strokeWidth={24} x1={outer.x} x2={inner.x} y1={outer.y} y2={inner.y} />;
        })}
      </svg>
      {[0, 6, 12, 18].map((hour) => {
        const spot = at(hour, radius + 50);
        return <div key={hour} style={{ display: "flex", position: "absolute", left: spot.x - 40, top: spot.y - 20, width: 80, justifyContent: "center", fontSize: 30, fontWeight: 600, color: "rgba(255,255,255,0.55)" }}>{String(hour).padStart(2, "0")}</div>;
      })}
      <div style={{ display: "flex", position: "absolute", left: cx - 150, top: cy - 30, width: 300, justifyContent: "center", fontSize: 54, fontWeight: 700, color: TEAL }}>00–06</div>
    </div>
  );
}

/** Two rings, for cards made before the hour and weekday counts. */
function RingsArt({ stats }: { stats: Wrapped["stats"] }) {
  const ring = (value: number, label: string) => {
    const r = 150;
    const c = 2 * Math.PI * r;
    return (
      <div key={label} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 30 }}>
        <div style={{ display: "flex", position: "relative", width: 360, height: 360 }}>
          <svg height={360} viewBox="0 0 360 360" width={360}>
            <circle cx={180} cy={180} fill="none" r={r} stroke="rgba(255,255,255,0.14)" strokeWidth={16} />
            <circle cx={180} cy={180} fill="none" r={r} stroke={TEAL} strokeDasharray={`${c * value} ${c}`} strokeLinecap="round" strokeWidth={16} transform="rotate(-90 180 180)" />
          </svg>
          <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: 360, height: 360, alignItems: "center", justifyContent: "center", fontSize: 76, fontWeight: 700, letterSpacing: -3 }}>{`${Math.round(value * 100)}%`}</div>
        </div>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 600, color: DIM }}>{label}</div>
      </div>
    );
  };
  return (
    <div style={{ display: "flex", width: W, height: TOP_H, alignItems: "center", justifyContent: "center", gap: 90 }}>
      {ring(stats.weekendShare, "on a weekend")}
      {ring(stats.nightShare, "after midnight")}
    </div>
  );
}

function ClockArt({ art }: { art: Art }) {
  const { stats } = art.wrapped;
  if (clockMode(stats) === "night") return stats.hourly?.length === 24 ? <DialArt hourly={stats.hourly} /> : <RingsArt stats={stats} />;
  return stats.weekly?.length === 7 ? <WeekArt weekly={stats.weekly} /> : <RingsArt stats={stats} />;
}

/** One dot per transaction paid for, the failed ones rose. */
function FeesArt({ art }: { art: Art }) {
  const fees = art.wrapped.stats.fees!;
  const { dots, perDot } = feeDots(fees);
  const columns = gridColumns(dots.length);
  const rows = Math.ceil(dots.length / columns);
  const cell = Math.min(120, Math.floor(Math.min(872 / columns, 760 / rows)));
  const size = Math.round(cell * 0.62);
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <div style={{ display: "flex", flexWrap: "wrap", position: "absolute", left: (W - columns * cell) / 2, top: Math.max(0, (780 - rows * cell) / 2), width: columns * cell }}>
        {dots.map((dot, index) => (
          <div key={index} style={{ display: "flex", width: cell, height: cell, alignItems: "center", justifyContent: "center" }}>
            <div style={{ display: "flex", width: size, height: size, borderRadius: 999, background: dot.failed ? ROSE : tint(TEAL, 0.85) }} />
          </div>
        ))}
      </div>
      <Legend
        items={[[tint(TEAL, 0.85), "went through"], ...(fees.failed ? [[ROSE, "failed, paid anyway"] as [string, string]] : [])]}
        note={perDot > 1 ? `1 dot = ${perDot} transactions` : undefined}
      />
    </div>
  );
}

/** A crowd of 100 with the top X% lit and this wallet ringed. */
function RankArt({ pct, caption }: { pct: number; caption: string }) {
  const people = crowd(pct);
  const dot = 58;
  const gap = 24;
  const width = dot * 10 + gap * 9;
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <div style={{ display: "flex", flexWrap: "wrap", position: "absolute", left: (W - width) / 2, top: 10, width, gap }}>
        {people.map((person, index) => (
          <div
            key={index}
            style={{
              display: "flex",
              width: dot,
              height: dot,
              borderRadius: 999,
              background: person.lit ? LILAC : "rgba(255,255,255,0.14)",
              ...(person.me ? { boxShadow: `0 0 0 8px rgba(255,255,255,0.92), 0 0 60px ${LILAC}` } : {}),
            }}
          />
        ))}
      </div>
      <Legend items={[["rgba(255,255,255,0.92)", caption]]} />
    </div>
  );
}

/** The persona's emblem, drawn large from its Lucide icon. */
function PersonaArt({ art }: { art: Art }) {
  const parts = PERSONA_GLYPH[art.wrapped.stats.persona];
  const size = 460;
  return (
    <div style={{ display: "flex", position: "relative", width: W, height: TOP_H }}>
      <Glow color={LILAC} size={1000} strength={0.45} x={540} y={420} />
      <div style={{ display: "flex", position: "absolute", left: 540 - size / 2, top: 420 - size / 2 }}>
        <svg fill="none" height={size} stroke={LILAC} strokeLinecap="round" strokeLinejoin="round" strokeWidth={0.5} viewBox="0 0 24 24" width={size}>
          {parts.map(([tag, attributes], index) => (tag === "path" ? <path key={index} {...attributes} /> : tag === "circle" ? <circle key={index} {...attributes} /> : <rect key={index} {...attributes} />))}
        </svg>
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
        <Frame art={art} src={await grain("dusk")} top={<Cluster art={art} color={LILAC} stocks={stats.topStocks} />}>
          <Hero big={String(stats.year)} color={LILAC} label="Oren Wrapped" line={`${possessive(shortName(wrapped))} year in ${words.market}.`} size={250} />
        </Frame>
      );
    case "first": {
      const first = stats.firstTrade!;
      return (
        <Frame art={art} src={await grain("rose")} top={<BigLogo art={art} color={ROSE} stock={first} word="Day one" />}>
          <Hero big={formatDay(first.at)} color={ROSE} label={`First ${first.side}`} line={first.name} size={130} />
        </Frame>
      );
    }
    case "trades":
      return (
        <Frame art={art} src={await grain("gold")} top={<TradesArt art={art} />}>
          <Hero big={stats.trades.toLocaleString("en-US")} color={GOLD} label="Trades" line="trades this year." size={250} />
        </Frame>
      );
    case "range": {
      const color = crypto ? TEAL : LILAC;
      return (
        <Frame art={art} src={await grain(crypto ? "teal" : "lilac")} top={<RangeArt art={art} color={color} />}>
          <Hero big={String(stats.stocks)} color={color} label="Range" line={`different ${stats.stocks === 1 ? words.one : words.many}.`} size={250} />
        </Frame>
      );
    }
    case "top":
      return (
        <Frame art={art} src={await grain("gold")} top={<BigLogo art={art} color={GOLD} stock={top!} word="#1" />}>
          <Hero big={top!.name} color={GOLD} label="Number one" line={`${top!.trades} trades`} size={130} />
        </Frame>
      );
    case "month": {
      const busiest = stats.busiestMonth!;
      return (
        <Frame art={art} src={await grain("gold")} top={<MonthArt art={art} />}>
          <Hero big={MONTHS[busiest.month - 1]} color={GOLD} label="Busiest month" line={`${busiest.trades} trades`} size={170} />
        </Frame>
      );
    }
    case "clock": {
      const night = clockMode(stats) === "night";
      const share = night ? stats.nightShare : stats.weekendShare;
      return (
        <Frame art={art} src={await grain("teal")} top={<ClockArt art={art} />}>
          <Hero big={`${Math.round(share * 100)}%`} color={TEAL} label={night ? "After midnight" : "On weekends"} line={night ? "of my trades, after midnight." : "of my trades, on a weekend."} size={250} />
        </Frame>
      );
    }
    case "fees": {
      const fees = stats.fees!;
      return (
        <Frame art={art} src={await grain("teal")} top={<FeesArt art={art} />}>
          <Hero big={formatSol(fees.sol)} color={TEAL} label="Network fees" line={`across ${fees.transactions.toLocaleString("en-US")} transactions`} size={200} />
        </Frame>
      );
    }
    case "volume":
      return (
        <Frame art={art} src={await grain("gold")} top={<Cluster art={art} color={GOLD} stocks={stats.topStocks} />}>
          <Hero big={formatUsd(amounts!.volumeUsd!)} color={GOLD} label="Volume" line={`traded in ${words.market}.`} size={190} />
        </Frame>
      );
    case "plays": {
      const order = ["degen", "best_call", "investment", "worst"] as const;
      const lead = [...amounts!.plays!].sort((a, b) => order.indexOf(a.play) - order.indexOf(b.play))[0];
      return (
        <Frame art={art} src={await grain("rose")} top={<BigLogo art={art} color={ROSE} stock={lead} />}>
          <Hero big={formatPct(lead.returnPct)} color={ROSE} label={PLAY_TITLE[lead.play]} line={`$${lead.ticker}`} size={210} />
        </Frame>
      );
    }
    case "rank": {
      const ranks = wrapped.ranks!;
      const byTrades = ranks.tradesTopPct != null;
      const pct = byTrades ? ranks.tradesTopPct! : ranks.topAssetTopPct!;
      return (
        <Frame art={art} src={await grain("lilac")} top={<RankArt caption={byTrades ? "You, among 100 Oren traders" : `You, among 100 ${top?.name} traders`} pct={pct} />}>
          <Hero big={`Top ${pct}%`} color={LILAC} label={byTrades ? "Oren traders" : `${top?.name} traders`} line={byTrades ? "by number of trades." : `of ${ranks.topAssetFans.toLocaleString("en-US")} fans.`} size={200} />
        </Frame>
      );
    }
    case "persona":
      return (
        <Frame art={art} src={await grain("dusk")} top={<PersonaArt art={art} />}>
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

type Draw = { width: number; height: number; fonts: Font[] };

/**
 * The art as an image: Satori lays it out as SVG, then sharp rasterizes and encodes it in
 * one native pass. That's about twice as fast as next/og's WebAssembly rasterizer plus a
 * PNG round trip, which matters on a half-CPU server rendering a dozen cards.
 */
async function raster(node: ReactNode, { width, height, fonts }: Draw) {
  const svg = await satori(<>{node}</>, { width, height, fonts });
  // `unlimited`: the paintings are inlined, so the SVG runs past libxml's default text limit.
  return sharp(Buffer.from(svg), { unlimited: true });
}

/**
 * The art as a JPEG: a full-bleed painting makes a PNG about 3 MB, a tenth of that as a
 * JPEG, which a phone on a slow network can actually download and share. Plain libjpeg,
 * not mozjpeg: mozjpeg is 7 times slower here for files only 9% smaller.
 */
async function draw(node: ReactNode, size: Draw): Promise<Rendered> {
  return { type: "image/jpeg", bytes: await (await raster(node, size)).jpeg({ quality: 86, chromaSubsampling: "4:4:4" }).toBuffer() };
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

/** Renders under way, by key: a burst of requests for one cold image shares one render. */
const rendering = new Map<string, Promise<Rendered>>();

const queued = renderQueue({ slots: 2, waiting: 24 });

async function cachedRender(parts: unknown, render: () => Promise<Rendered>): Promise<Rendered> {
  const key = createHash("sha256").update(JSON.stringify(parts)).digest("base64url");
  const hit = rendered.get(key);
  if (hit) {
    // Most recently used goes last, so eviction takes the stalest.
    rendered.delete(key);
    rendered.set(key, hit);
    return hit;
  }
  let job = rendering.get(key);
  if (!job) {
    job = queued(render)
      .then((image) => {
        rendered.set(key, image);
        renderedBytes += image.bytes.byteLength;
        for (const [oldest, entry] of rendered) {
          if (renderedBytes <= RENDER_CACHE_BYTES) break;
          rendered.delete(oldest);
          renderedBytes -= entry.bytes.byteLength;
        }
        return image;
      })
      .finally(() => rendering.delete(key));
    rendering.set(key, job);
  }
  return job;
}

/** A render the queue turned away, as a short 503; anything else is a real failure. */
async function orBusy(render: () => Promise<Response>): Promise<Response> {
  try {
    return await render();
  } catch (error) {
    if (!(error instanceof RenderBusyError)) throw error;
    return new Response("Busy, try again shortly", { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  }
}

/**
 * One scene as a 1080 × 1920 JPEG, the shape of a story on X, Instagram or TikTok.
 * `private` images (the owner's own figures) are never cached.
 */
export async function renderWrappedScene(wrapped: Wrapped, key: WrappedSceneKey, options: { private?: boolean } = {}) {
  if (!scenesFor(wrapped.stats, wrapped.amounts, wrapped.ranks).includes(key)) return null;
  return orBusy(async () => {
    const image = await cachedRender(["scene", key, wrapped], async () => {
      const { art, fonts: loadedFonts } = await loadArt(wrapped);
      return draw(await sceneArt(art, key), { width: W, height: H, fonts: loadedFonts });
    });
    return respond(image, options.private ? { "Cache-Control": "private, no-store" } : CACHE);
  });
}

/** The link preview (1200 × 630). */
export async function renderWrappedImage(wrapped: Wrapped) {
  return orBusy(async () => respond(await cachedRender(["preview", wrapped], () => drawWrappedImage(wrapped)), CACHE));
}

async function drawWrappedImage(wrapped: Wrapped): Promise<Rendered> {
  const { art, fonts: loadedFonts } = await loadArt(wrapped);
  const { stats } = wrapped;
  const cardSrc = await grain(stats.kind === "crypto" ? "teal" : "dusk");
  const persona = personaCopy(stats);
  const [brand, ground] = await Promise.all([loadBrandFonts(), valley()]);
  const titleSize = persona.title.length > 18 ? 68 : 84;
  return draw(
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
  );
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
  return orBusy(async () => respond(await cachedRender(["landing"], drawLandingImage), { "Cache-Control": "public, max-age=3600, s-maxage=86400" }));
}

async function drawLandingImage(): Promise<Rendered> {
  const [brand, loadedMark, ground, [top, card, persona]] = await Promise.all([loadBrandFonts(), loadMark(), valley(), loadExamples()]);
  const story = (src: string, style: Record<string, string | number>) => (
    <div style={{ display: "flex", position: "absolute", width: 220, height: 391, borderRadius: 20, overflow: "hidden", boxShadow: "0 30px 60px rgba(40,30,20,0.35)", ...style }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
      <img alt="" height={391} src={src} width={220} />
    </div>
  );
  return draw(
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
  );
}

/** The video's scenes, in order: the opening, the drop on the trade count, the number one, the persona and the card. */
export async function renderWrappedFrames(wrapped: Wrapped): Promise<ArrayBuffer[]> {
  const { art, fonts: loadedFonts } = await loadArt(wrapped);
  const available = scenesFor(wrapped.stats, wrapped.amounts, wrapped.ranks);
  const keys = (["intro", "trades", "top", "rank", "persona", "card"] as const).filter((key) => available.includes(key));
  // PNG, lightly compressed: ffmpeg reads them once, so speed beats size.
  return Promise.all(
    // Through the same queue as every other render; a full queue fails the video (503).
    keys.map((key) => queued(async () => {
      const png = await (await raster(await sceneArt(art, key), { width: W, height: H, fonts: loadedFonts })).png({ compressionLevel: 1 }).toBuffer();
      return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
    })),
  );
}
