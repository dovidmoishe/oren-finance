import { z } from 'zod';
export const rule = z
  .object({
    signal: z.enum(['trend', 'momentum', 'dip']),
    days: z.number().int().min(5).max(60),
    thresholdBps: z.number().int().min(0).max(500),
    allocationPct: z.number().int().min(10).max(100),
  })
  .strict();
export const brief =
  'Design one long-only QQQ paper strategy for future daily sessions. Each entrant starts with $10,000 and pays 10 basis points per trade. Decide after a daily close and rebalance at the following session close. Choose trend (close above simple average including today), momentum (gain over N sessions), or dip (discount below that average). Hold the chosen allocation only when the signal exceeds your threshold, otherwise cash. No optimization or future data. Return only a JSON object with signal (trend, momentum or dip), days (integer 5 to 60), thresholdBps (integer 0 to 500), allocationPct (integer 10 to 100).';
