// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { chunkFiles, listDefaultLintFiles } from "@/scripts/lint-bounded.mjs";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

it("splits the default eslint file set into bounded chunks without dropping files", async () => {
  const files: string[] = await listDefaultLintFiles(appRoot);
  expect(files.length).toBeGreaterThan(10);
  expect(files.some((file) => file.endsWith(path.join("tests", "unit", "lint-bounded.test.ts")))).toBe(true);
  expect(files.every((file) => !file.includes(`${path.sep}node_modules${path.sep}`))).toBe(true);
  expect(files.every((file) => !file.includes(`${path.sep}.next${path.sep}`))).toBe(true);
  const chunks = chunkFiles(files);
  expect(chunks.flat()).toEqual(files);
  expect(chunks.every((chunk) => chunk.length <= 12)).toBe(true);
  // Source guard: the bounded run must report everything eslint would, and spawn the real bin.
  const source = readFileSync(path.join(appRoot, "scripts/lint-bounded.mjs"), "utf8");
  expect(source).not.toMatch(/--quiet|--max-warnings|--fix/);
  expect(source).not.toMatch(/require\.resolve\('eslint\/bin\/eslint\.js'\)/);
  const require = createRequire(import.meta.url);
  const manifest = require.resolve("eslint/package.json");
  expect(existsSync(path.join(path.dirname(manifest), require(manifest).bin.eslint))).toBe(true);
}, 60_000);
