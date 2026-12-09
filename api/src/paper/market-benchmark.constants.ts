import { aiAccountIds, type AiAccountId } from '../../types/paper-market';
import { HOUR } from './strategy';

// Ten days from funding.
export const FINAL_HOUR = 240;
export const EXPERIMENT = 'five-ai-v3';
/**
 * v2 scans are keyed by the absolute clock hour (about 495,000 in 2026); the
 * first cohort keyed four-hour screens by epoch (0 to 240) in the same table.
 */
export const SCAN_HOUR_FLOOR = Math.floor(
  Date.parse('2026-01-01T00:00:00Z') / HOUR,
);
export const cohort: readonly AiAccountId[] = aiAccountIds;
