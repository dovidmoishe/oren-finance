import type { Params } from '../../../types/strategies';

/** pending (nothing approved yet) -> active -> revoked. Expiry is read from the active version. */
export type MandateStatus = 'pending' | 'active' | 'revoked';

/** proposed -> approved | discarded; approved -> superseded by the next approval. */
export type MandateVersionStatus =
  'proposed' | 'approved' | 'superseded' | 'discarded';

/** Research by default. There is no live mode: a mandate never grants live trading. */
export type MandateMode = 'research' | 'paper';

/**
 * What a job may do: run a strategy test, compare candidates, start a paper
 * run or retire one. `start` and `retire` need paper mode.
 */
export type MandatePermission = 'test' | 'compare' | 'start' | 'retire';

/** running -> done | failed | abandoned (lease lapsed). */
export type MandateJobStatus = 'running' | 'done' | 'failed' | 'abandoned';

/** Why the server refused a job. Stable codes for logs, alerts and the UI. */
export type MandateDenial =
  | 'not_found'
  | 'pending'
  | 'revoked'
  | 'expired'
  | 'stale_version'
  | 'permission'
  | 'concurrency'
  | 'cadence'
  | 'inference_budget'
  | 'loss_budget'
  | 'duplicate'
  | 'lease_lost';

export interface MandateTerms {
  mode: MandateMode;
  permissions: MandatePermission[];
  strategyVersionId: string;
  assets: string[];
  params: Params;
  dailyInferenceMicros: bigint;
  dailyLossMicros: bigint;
  cadenceSeconds: number;
  maxConcurrent: number;
  expiresAt: Date;
}

/** Wire shapes. USD amounts are exact decimal strings from the micro-USD columns. */
export interface MandateVersionView {
  version: number;
  status: MandateVersionStatus;
  mode: MandateMode;
  permissions: MandatePermission[];
  strategyVersionId: string;
  assets: string[];
  params: Params;
  dailyInferenceUsd: string;
  dailyLossUsd: string;
  cadenceSeconds: number;
  maxConcurrent: number;
  expiresAt: string;
  proposalExpiresAt: string;
  approvedAt: string | null;
  createdAt: string;
}

export interface MandateView {
  id: string;
  name: string;
  status: MandateStatus;
  /** True when active but past the approved version's expiry. */
  expired: boolean;
  activeVersion: number | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
  revokedAt: string | null;
  versions: MandateVersionView[];
}

export interface MandateJobView {
  id: string;
  version: number;
  permission: MandatePermission;
  status: MandateJobStatus;
  /** What counts against the cap: the reported cost, else the reservation. */
  inferenceUsd: string;
  lossUsd: string;
  failure: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface MandateUsageView {
  /** Since 00:00 UTC. */
  inferenceUsd: string;
  lossUsd: string;
  running: number;
  jobs: MandateJobView[];
}
