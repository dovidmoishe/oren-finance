import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";

// Satori draws this card and only understands inline styles. The painting is the same
// valley as the site image, faded so the name can sit on the left. No price on the card.

export const STOCK_OG_SIZE = { width: 1200, height: 630 };
export const STOCK_OG_LINE = "Research on Oren";

type Font = { name: string; data: Buffer; weight: 500 | 600; style: "normal" };
type Art = { background: string; mark: string };

let fonts: Promise<Font[]> | undefined;
let art: Promise<Art> | undefined;

function loadFonts() {
  const file = (subset: string, weight: number) =>
    readFile(join(process.cwd(), `node_modules/@fontsource/onest/files/onest-${subset}-${weight}-normal.woff`));
  fonts ??= Promise.all(
    ([500, 600] as const).flatMap((weight) =>
      ["latin", "latin-ext"].map(async (subset) => ({ name: "Onest", data: await file(subset, weight), weight, style: "normal" as const })),
    ),
  );
  return fonts;
}

/** The valley painting, cropped to the land and faded to paper on the left. */
async function loadArt(): Promise<Art> {
  art ??= (async () => {
    const [source, mark] = await Promise.all([
      readFile(join(process.cwd(), "app/opengraph-image.png")),
      readFile(join(process.cwd(), "public/oren-email-mark.png"), "base64"),
    ]);
    const meta = await sharp(source).metadata();
    const width = meta.width ?? 1200;
    const height = meta.height ?? 630;
    const cropHeight = Math.min(height, Math.round(height * 0.72));
    const fade = Buffer.from(
      `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fcfaf7"/><stop offset="0.42" stop-color="#fcfaf7"/><stop offset="0.74" stop-color="#fcfaf7" stop-opacity="0"/></linearGradient></defs><rect width="1200" height="630" fill="url(#g)"/></svg>`,
    );
    const background = await sharp(source)
      .extract({ left: 0, top: 0, width, height: cropHeight })
      .resize(STOCK_OG_SIZE.width, STOCK_OG_SIZE.height, { fit: "cover", position: "centre" })
      .composite([{ input: fade }])
      .png()
      .toBuffer();
    return { background: `data:image/png;base64,${background.toString("base64")}`, mark: `data:image/png;base64,${mark}` };
  })();
  return art;
}

function nameSize(name: string) {
  if (name.length > 42) return 46;
  if (name.length > 28) return 56;
  if (name.length > 16) return 68;
  return 80;
}

export function stockCard({ name, ticker, background, mark }: { name: string; ticker: string; background: string; mark: string }) {
  const symbol = ticker.trim();
  return (
    <div style={{ position: "relative", width: STOCK_OG_SIZE.width, height: STOCK_OG_SIZE.height, display: "flex", background: "#fcfaf7", fontFamily: "Onest" }}>
      <img alt="" src={background} width={STOCK_OG_SIZE.width} height={STOCK_OG_SIZE.height} style={{ position: "absolute", top: 0, left: 0 }} />
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: 700, height: STOCK_OG_SIZE.height, padding: "64px 72px" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <img alt="" src={mark} width={44} height={44} />
          <div style={{ marginLeft: 14, fontSize: 20, fontWeight: 600, letterSpacing: 2.4, color: "#534c43" }}>OREN</div>
        </div>
        <div style={{ display: "flex", marginTop: 28, maxWidth: 620, fontSize: nameSize(name), fontWeight: 600, lineHeight: 1.05, letterSpacing: -1.4, color: "#13100c" }}>{name}</div>
        {symbol ? (
          <div style={{ display: "flex", marginTop: 22 }}>
            <div style={{ display: "flex", fontSize: 22, fontWeight: 600, color: "#574683", background: "#eee9ff", borderRadius: 999, padding: "8px 16px" }}>{symbol}</div>
          </div>
        ) : null}
        <div style={{ display: "flex", marginTop: 28, fontSize: 28, fontWeight: 500, color: "#746c62" }}>{STOCK_OG_LINE}</div>
      </div>
    </div>
  );
}

/** PNG card for one stock. The route returns this response. */
export async function renderStockCard(input: { name: string; ticker?: string }) {
  const [loaded, loadedFonts] = await Promise.all([loadArt(), loadFonts()]);
  return new ImageResponse(stockCard({ name: input.name, ticker: input.ticker ?? "", ...loaded }), { ...STOCK_OG_SIZE, fonts: loadedFonts });
}
