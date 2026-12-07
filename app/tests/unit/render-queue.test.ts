// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RenderBusyError, renderQueue } from "@/lib/render-queue";

/** A job that finishes when told to, recording how many ran at once. */
function gate(stats: { now: number; peak: number }) {
  let open!: () => void;
  const done = new Promise<void>((resolve) => (open = resolve));
  return {
    open,
    work: async () => {
      stats.now += 1;
      stats.peak = Math.max(stats.peak, stats.now);
      await done;
      stats.now -= 1;
      return "ok";
    },
  };
}

describe("renderQueue", () => {
  it("runs at most `slots` at once, queues the next, refuses past the queue", async () => {
    const queued = renderQueue({ slots: 2, waiting: 2 });
    const stats = { now: 0, peak: 0 };
    const gates = Array.from({ length: 4 }, () => gate(stats));
    const jobs = gates.map((g) => queued(g.work));
    await expect(queued(async () => "late")).rejects.toBeInstanceOf(RenderBusyError);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stats.now).toBe(2);
    for (const g of gates) g.open();
    expect(await Promise.all(jobs)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(stats.peak).toBe(2);
    // Every slot came back: a fresh burst runs again.
    expect(await queued(async () => "again")).toBe("again");
  });

  it("frees the slot of a failed render", async () => {
    const queued = renderQueue({ slots: 1, waiting: 0 });
    await expect(queued(async () => { throw new Error("boom"); })).rejects.toThrow(/boom/);
    expect(await queued(async () => "next")).toBe("next");
  });
});
