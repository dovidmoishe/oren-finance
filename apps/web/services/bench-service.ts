import { z } from "zod";
import { apiRequest } from "./api-client";
import type { Evidence } from "@/app/bench/evidence";
const snapshot = z.object({
  seasonId: z.string(),
  enabled: z.boolean(),
  session: z.number().int().nullable(),
  accounts: z.array(
    z.object({
      id: z.string(),
      equity: z.number().nonnegative(),
      equityWithFees: z.number().nonnegative(),
      target: z.number().int().min(0).max(100),
    }),
  ),
});
export async function readArena(signal: AbortSignal, season: Evidence["season"]) {
  const data = snapshot.parse(
    await apiRequest<unknown>("/bench/arena", { signal, cache: "no-store" }),
  );
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(season)),
  );
  const hash = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== data.seasonId) throw new Error("Arena season mismatch");
  return data;
}
