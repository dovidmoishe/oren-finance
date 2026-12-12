import { z } from "zod";
import type { ToWorker } from "../services/private-balance/protocol";

const id = z.int().positive();
const text = z.string().min(1);
export const requestId = z.object({
  id,
  request: z.object({ signature: z.unknown().optional() }).catch({}),
});
const request = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("warm") }),
  z.strictObject({
    type: z.literal("open"),
    wallet: text,
    signature: z.instanceof(Uint8Array).refine((bytes) => bytes.length === 64 && bytes.buffer instanceof ArrayBuffer),
  }),
  z.strictObject({ type: z.literal("register") }),
  z.strictObject({ type: z.literal("linkProof"), appId: text, userId: text }),
  z.strictObject({ type: z.literal("balances") }),
  z.strictObject({ type: z.literal("cashOut"), amountAtomic: z.string().regex(/^[1-9]\d{0,17}$/) }),
  z.strictObject({ type: z.literal("txStatus"), signature: text, blockhash: text.optional() }),
  z.strictObject({ type: z.literal("close") }),
]);

export const workerMessage: z.ZodType<ToWorker> = z.union([
  z.strictObject({ id, request }),
  z.strictObject({ tokenFor: id, token: text.nullable() }),
]);
