import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Satori needs font bytes. Every server-drawn card shares these Onest weights.

export type OgFont = { name: string; data: Buffer; weight: 500 | 600; style: "normal" };

let fonts: Promise<OgFont[]> | undefined;

export function loadOnest() {
  const file = (subset: string, weight: number) =>
    readFile(join(process.cwd(), `node_modules/@fontsource/onest/files/onest-${subset}-${weight}-normal.woff`));
  fonts ??= Promise.all(
    ([500, 600] as const).flatMap((weight) =>
      ["latin", "latin-ext"].map(async (subset) => ({ name: "Onest", data: await file(subset, weight), weight, style: "normal" as const })),
    ),
  );
  return fonts;
}
