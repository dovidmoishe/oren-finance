// @vitest-environment node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("every language matches the English keys, placeholders and plural forms", () => {
  const script = fileURLToPath(new URL("../../scripts/validate-translations.mjs", import.meta.url));
  expect(execFileSync(process.execPath, [script], { encoding: "utf8" })).toMatch(/Translations match English/);
});
