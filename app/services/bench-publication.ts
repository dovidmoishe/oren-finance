import "server-only";
import { z } from "zod";
import { serverApiBase } from "@/lib/seo-catalog";

const publication = z.object({ published: z.literal(true) });

export async function benchPublished() {
  const base = serverApiBase();
  if (!base) return false;
  try {
    const response = await fetch(`${base}/bench/arena`, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    return response.ok && publication.safeParse(await response.json()).success;
  } catch {
    // A failed or malformed response must never release private research.
    return false;
  }
}
