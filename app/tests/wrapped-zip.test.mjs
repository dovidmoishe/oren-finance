import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

function loadZip() {
  const code = ts.transpileModule(readFileSync(new URL("../lib/zip.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, Uint8Array, Uint32Array, DataView, TextEncoder, Math, Date });
  return exports;
}

const { crc32, zipStored } = loadZip();
const bytes = (text) => new TextEncoder().encode(text);

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(bytes("123456789")), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test("a stored zip lists its files and keeps their bytes exactly", () => {
  const archive = zipStored([
    { name: "oren-wrapped-2026-intro.jpg", bytes: bytes("first card") },
    { name: "oren-wrapped-2026-card.jpg", bytes: new Uint8Array([0, 255, 1, 254]) },
  ]);
  const view = new DataView(archive.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50, "starts with a local file header");
  const end = archive.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, "ends with the directory record");
  assert.equal(view.getUint16(end + 10, true), 2, "two entries");

  // Cross-check with the system unzip, where there is one.
  let unzip = true;
  try {
    execFileSync("unzip", ["-v"], { stdio: "ignore" });
  } catch {
    unzip = false;
  }
  if (!unzip) return;
  const dir = mkdtempSync(join(tmpdir(), "wrapped-zip-"));
  try {
    const file = join(dir, "cards.zip");
    writeFileSync(file, archive);
    const listing = execFileSync("unzip", ["-t", file], { encoding: "utf8" });
    assert.match(listing, /No errors detected/);
    assert.equal(execFileSync("unzip", ["-p", file, "oren-wrapped-2026-intro.jpg"], { encoding: "utf8" }), "first card");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
