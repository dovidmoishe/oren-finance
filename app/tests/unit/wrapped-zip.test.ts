// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, zipStored } from "@/lib/zip";

const bytes = (text: string) => new TextEncoder().encode(text);

function hasUnzip() {
  try {
    execFileSync("unzip", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("stored zip", () => {
  it("computes the standard crc32 check value", () => {
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("lists its files and keeps their bytes exactly", () => {
    const archive = zipStored([
      { name: "oren-wrapped-2026-intro.jpg", bytes: bytes("first card") },
      { name: "oren-wrapped-2026-card.jpg", bytes: new Uint8Array([0, 255, 1, 254]) },
    ]);
    const view = new DataView(archive.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const end = archive.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);

    // Cross-check with the system unzip, where there is one.
    if (!hasUnzip()) return;
    const dir = mkdtempSync(join(tmpdir(), "wrapped-zip-"));
    try {
      const file = join(dir, "cards.zip");
      writeFileSync(file, archive);
      expect(execFileSync("unzip", ["-t", file], { encoding: "utf8" })).toMatch(/No errors detected/);
      expect(execFileSync("unzip", ["-p", file, "oren-wrapped-2026-intro.jpg"], { encoding: "utf8" })).toBe("first card");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
