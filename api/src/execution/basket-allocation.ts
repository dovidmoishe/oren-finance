import type { Basket, BasketCandidate } from '../../types/execution';
import { MIN_BASKET_LEG_USD } from '../config/constants';

/** Pure basket construction: parse the request, rank candidates, split cents. */

export function parseRequestedCount(prompt: string): number | undefined {
  const lower = prompt.toLowerCase();
  const words = new Map([
    ['two', 2],
    ['three', 3],
    ['four', 4],
    ['five', 5],
  ]);
  for (const [word, count] of words) {
    if (new RegExp(`\\b${word}\\b`).test(lower)) return count;
  }
  const match = lower.match(/\b([2-5])\b/);
  return match ? Number(match[1]) : undefined;
}

export function normalizeCandidates(
  candidates: BasketCandidate[],
): BasketCandidate[] {
  const seen = new Set<string>();
  return candidates
    .filter((candidate) => candidate.assetId && candidate.ticker)
    .sort((a, b) => b.opportunityScore - a.opportunityScore)
    .filter((candidate) => {
      const key = candidate.assetId.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Score-weighted split in whole cents; every leg gets at least the minimum. */
export function allocateBasket(
  amountUsd: number,
  candidates: BasketCandidate[],
): { candidate: BasketCandidate; amountUsd: number; weightPercent: number }[] {
  const scores = candidates.map((candidate) =>
    Math.max(candidate.opportunityScore || 0, 1),
  );
  const totalScore = scores.reduce((sum, score) => sum + score, 0);
  let remainingCents = Math.round(amountUsd * 100);

  return candidates.map((candidate, index) => {
    const isLast = index === candidates.length - 1;
    const remainingLegs = candidates.length - index - 1;
    const maxForCurrent =
      remainingCents - remainingLegs * MIN_BASKET_LEG_USD * 100;
    const weightedCents = Math.round(
      (amountUsd * 100 * scores[index]) / totalScore,
    );
    const cents = isLast
      ? remainingCents
      : Math.min(
          maxForCurrent,
          Math.max(MIN_BASKET_LEG_USD * 100, weightedCents),
        );
    remainingCents -= cents;
    const legAmount = cents / 100;
    return {
      candidate,
      amountUsd: legAmount,
      weightPercent: roundHundredths((legAmount / amountUsd) * 100),
    };
  });
}

export function buildBasketRationale(candidate: BasketCandidate): string {
  const score = Math.round(candidate.opportunityScore);
  return `${candidate.ticker} is included from Oren opportunities with an opportunity score of ${score}.`;
}

export function buildBasketThesis(prompt: string, legCount: number): string {
  return `A ${legCount}-stock basket generated from deterministic Oren opportunity data for: ${prompt.trim()}`;
}

export function riskLabelFromCandidates(
  candidates: BasketCandidate[],
): Basket['riskLabel'] {
  const volatilities = candidates
    .map((candidate) => candidate.signals?.volatility30d)
    .filter((value): value is number => Number.isFinite(value));
  if (volatilities.length === 0) return 'moderate';
  const avg =
    volatilities.reduce((sum, value) => sum + value, 0) / volatilities.length;
  if (avg < 2) return 'low';
  if (avg < 5) return 'moderate';
  if (avg < 8) return 'elevated';
  return 'high';
}

/** Display rounding for USD totals and weights (not for on-chain amounts). */
export function roundHundredths(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}
