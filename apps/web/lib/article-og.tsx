import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { loadOnest } from "@/lib/og-fonts";

// The share card for blog posts and changelog entries: the wordmark and where the
// piece lives, the headline, its date, and a painting in a panel on the right.
// Satori draws it and only understands inline styles.

export const ARTICLE_OG_SIZE = { width: 1200, height: 630 };

const PANEL = { width: 468, height: 518, inset: 56 };

/** Paintings with a clear sky and land in their top part. A slug always gets the same one. */
const PAINTINGS = ["valley-fork.webp", "valley-watergate.webp", "login-valley.webp", "lost-trail.webp"] as const;

const INK = "#13100c";
const MUTED = "#746c62";
const PAPER = "#fcfaf7";

export type ArticleCard = {
  /** Where the piece lives, beside the wordmark: "Changelog", "Blog" or a release name. */
  kind: string;
  title: string;
  /** Already formatted for reading, such as "December 18, 2026". */
  date: string;
  /** Picks the painting, so a card keeps its painting across builds. */
  slug: string;
};

const paintings = new Map<string, Promise<string>>();
let mark: Promise<string> | undefined;

export function paintingFor(slug: string) {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PAINTINGS[hash % PAINTINGS.length] ?? PAINTINGS[0];
}

/** The top of the painting, where the sky and hills are, cut to the panel. */
function loadPainting(file: string) {
  let painting = paintings.get(file);
  if (!painting) {
    painting = (async () => {
      const source = await readFile(join(process.cwd(), "public/landing", file));
      const { width = PANEL.width, height = PANEL.height } = await sharp(source).metadata();
      const png = await sharp(source)
        .extract({ left: 0, top: 0, width, height: Math.round(height * 0.78) })
        .resize(PANEL.width * 2, PANEL.height * 2, { fit: "cover", position: "centre" })
        .png()
        .toBuffer();
      return `data:image/png;base64,${png.toString("base64")}`;
    })();
    paintings.set(file, painting);
  }
  return painting;
}

function loadMark() {
  mark ??= readFile(join(process.cwd(), "public/oren-email-mark.png"), "base64").then((data) => `data:image/png;base64,${data}`);
  return mark;
}

/** Long headlines step down so three lines always fit beside the panel. */
export function headlineSize(title: string) {
  if (title.length > 80) return 46;
  if (title.length > 56) return 54;
  if (title.length > 34) return 62;
  return 72;
}

function articleCard({ kind, title, date, painting, mark }: Omit<ArticleCard, "slug"> & { painting: string; mark: string }) {
  const size = headlineSize(title);
  return (
    <div style={{ position: "relative", display: "flex", width: ARTICLE_OG_SIZE.width, height: ARTICLE_OG_SIZE.height, background: PAPER, fontFamily: "Onest" }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 1200 - PANEL.width - PANEL.inset * 2 - 8, height: "100%", padding: "64px 0 60px 68px" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
          <img alt="" src={mark} width={40} height={40} />
          <div style={{ marginLeft: 12, fontSize: 26, fontWeight: 600, letterSpacing: -0.4, color: INK }}>Oren</div>
          <div style={{ width: 1, height: 26, margin: "0 18px", background: "#d8d0c4" }} />
          <div style={{ fontSize: 24, fontWeight: 500, color: MUTED }}>{kind}</div>
        </div>
        <div style={{ display: "flex", fontSize: size, fontWeight: 500, lineHeight: 1.06, letterSpacing: -size * 0.045, color: INK }}>{title}</div>
        <div style={{ display: "flex", fontSize: 22, fontWeight: 500, color: MUTED }}>{date}</div>
      </div>
      <div
        style={{
          position: "absolute",
          top: (ARTICLE_OG_SIZE.height - PANEL.height) / 2,
          right: PANEL.inset,
          display: "flex",
          width: PANEL.width,
          height: PANEL.height,
          borderRadius: 28,
          overflow: "hidden",
          border: "1px solid rgba(19, 16, 12, 0.08)",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page element. */}
        <img alt="" src={painting} width={PANEL.width} height={PANEL.height} />
      </div>
    </div>
  );
}

/** PNG share card for one post or changelog entry. Route handlers return this response. */
export async function renderArticleCard({ slug, ...card }: ArticleCard) {
  const [painting, loadedMark, fonts] = await Promise.all([loadPainting(paintingFor(slug)), loadMark(), loadOnest()]);
  return new ImageResponse(articleCard({ ...card, painting, mark: loadedMark }), { ...ARTICLE_OG_SIZE, fonts });
}
