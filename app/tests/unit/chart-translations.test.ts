// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const locales = ["en", "de", "fr", "id", "vi", "uk", "pt-BR", "zh-CN", "zh-TW"];
/** One native spelling per locale catches a catalog saved through the wrong encoding. */
const anchors: Record<string, [string, string]> = {
  de: ["open", "Eröffnung"], fr: ["close", "Clôture"], vi: ["time", "Thời gian"], uk: ["open", "Відкриття"],
  "pt-BR": ["price", "Preço"], "zh-CN": ["open", "开盘"], "zh-TW": ["open", "開盤"],
};

describe("chart translations", () => {
  it.each(locales)("%s keeps its Unicode intact", (locale) => {
    const { chart } = JSON.parse(readFileSync(new URL(`../../i18n/messages/${locale}.json`, import.meta.url), "utf8")) as { chart: Record<string, string> };
    for (const [key, value] of Object.entries(chart)) {
      expect(value, `${locale}.chart.${key}`).not.toMatch(/[?�]/u);
    }
    const anchor = anchors[locale];
    if (anchor) expect(chart[anchor[0]]).toBe(anchor[1]);
  });
});
