import { apiRequest } from "./api-client";

export type AwardStatus = "available" | "pending" | "paused" | "paid" | "expired";

export interface WeeklyAward {
  id: string;
  ticker: string;
  deadline: string;
  status: AwardStatus;
  /** The payout transaction, once paid. */
  signature: string | null;
  /** Exact stock amount the server recorded, once paid. */
  amount: string | null;
}

export interface WeeklyRewardsSummary {
  enabled: boolean;
  current: { volume: string; trades: number; endsAt: string } | null;
  awards: WeeklyAward[];
}

export class RewardsResponseError extends Error {
  override name = "RewardsResponseError";
}

const AWARD_STATUSES: readonly string[] = ["available", "pending", "paused", "paid", "expired"];
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};
const text = (value: unknown) => (typeof value === "string" ? value : null);

function parseAward(value: unknown): WeeklyAward {
  const raw = record(value);
  const id = text(raw.id);
  const ticker = text(raw.ticker);
  const deadline = text(raw.deadline);
  const status = text(raw.status);
  if (!id || !ticker || !deadline || !status || !AWARD_STATUSES.includes(status))
    throw new RewardsResponseError("Unexpected award in rewards response");
  return {
    id,
    ticker,
    deadline,
    // Checked against AWARD_STATUSES above.
    status: status as AwardStatus,
    signature: text(raw.signature),
    amount: text(raw.amount),
  };
}

/** Parses `GET rewards/weekly/me`; a disabled campaign has no other fields. */
export function parseWeeklyRewards(value: unknown): WeeklyRewardsSummary {
  const raw = record(value);
  if (typeof raw.enabled !== "boolean") throw new RewardsResponseError("Unexpected rewards response");
  if (!raw.enabled) return { enabled: false, current: null, awards: [] };
  const current = raw.current == null ? null : record(raw.current);
  const volume = text(current?.volume);
  const endsAt = text(current?.endsAt);
  if (current && (!volume || !endsAt || typeof current.trades !== "number"))
    throw new RewardsResponseError("Unexpected rewards progress");
  return {
    enabled: true,
    current: current && volume && endsAt ? { volume, trades: Number(current.trades), endsAt } : null,
    awards: Array.isArray(raw.awards) ? raw.awards.map(parseAward) : [],
  };
}

export function parseClaimResult(value: unknown): { id: string; status: "pending" | "paid" } {
  const raw = record(value);
  const id = text(raw.id);
  if (!id || (raw.status !== "pending" && raw.status !== "paid"))
    throw new RewardsResponseError("Unexpected claim response");
  return { id, status: raw.status };
}

async function bearer(getAccessToken: () => Promise<string | null>) {
  const token = await getAccessToken();
  if (!token) throw new Error("Session unavailable");
  return { Authorization: `Bearer ${token}` };
}

export async function getWeeklyRewards(getAccessToken: () => Promise<string | null>, signal?: AbortSignal) {
  const headers = await bearer(getAccessToken);
  return parseWeeklyRewards(await apiRequest<unknown>("rewards/weekly/me", { headers, cache: "no-store", signal }));
}

export async function claimWeeklyReward(getAccessToken: () => Promise<string | null>, awardId: string) {
  const headers = await bearer(getAccessToken);
  return parseClaimResult(
    await apiRequest<unknown>(`rewards/weekly/${encodeURIComponent(awardId)}/claim`, { method: "POST", headers }),
  );
}
