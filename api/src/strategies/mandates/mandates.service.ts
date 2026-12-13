import { Injectable, NotFoundException } from '@nestjs/common';
import {
  formatRaw,
  InvalidAmountError,
  parseUiAmount,
} from '../../common/amount';
import { resolveParams, StrategyError } from '../contract';
import { StrategyVersionStore } from '../strategy-versions.store';
import {
  chargedMicros,
  checkExpiry,
  InvalidMandateError,
  proposalExpiry,
  resolvePermissions,
} from './mandate-rules';
import { MandateStrategyError } from './mandates.errors';
import { MandateRepository } from './mandates.repository';
import type {
  MandateJobRow,
  MandateRow,
  MandateVersionRow,
} from './mandates.schema';
import type {
  MandateJobView,
  MandateMode,
  MandateTerms,
  MandateUsageView,
  MandateVersionView,
  MandateView,
} from './mandates.types';

/** Micro-USD: budgets are exact to a millionth of a dollar. */
const USD_DECIMALS = 6;

/** Terms as an owner sends them; parsed by the DTO, settled here. */
export interface MandateTermsInput {
  mode?: MandateMode;
  permissions?: string[];
  strategyVersionId: string;
  assets: string[];
  params?: Record<string, string | number>;
  dailyInferenceUsd: string;
  dailyLossUsd: string;
  cadenceSeconds: number;
  maxConcurrent: number;
  expiresAt: string;
}

/** The owner's side of mandates: propose, revise, approve, revoke and read. */
@Injectable()
export class MandateService {
  constructor(
    private readonly repo: MandateRepository,
    private readonly versions: StrategyVersionStore,
  ) {}

  async create(
    ownerId: string,
    input: MandateTermsInput & { name: string },
  ): Promise<MandateView> {
    const now = new Date();
    const terms = await this.terms(ownerId, input, now);
    const { mandate } = await this.repo.create({
      ownerId,
      name: input.name.trim(),
      terms,
      proposalExpiresAt: proposalExpiry(now),
    });
    return this.get(ownerId, mandate.id);
  }

  async revise(
    ownerId: string,
    mandateId: string,
    input: MandateTermsInput & { baseVersion: number },
  ): Promise<MandateView> {
    const now = new Date();
    const terms = await this.terms(ownerId, input, now);
    await this.repo.propose({
      ownerId,
      mandateId,
      baseVersion: input.baseVersion,
      terms,
      proposalExpiresAt: proposalExpiry(now),
    });
    return this.get(ownerId, mandateId);
  }

  async approve(
    ownerId: string,
    mandateId: string,
    version: number,
  ): Promise<MandateView> {
    await this.repo.approve(ownerId, mandateId, version);
    return this.get(ownerId, mandateId);
  }

  async revoke(ownerId: string, mandateId: string): Promise<MandateView> {
    await this.repo.revoke(ownerId, mandateId);
    return this.get(ownerId, mandateId);
  }

  async get(ownerId: string, mandateId: string): Promise<MandateView> {
    const { mandate, versions } = await this.repo.get(ownerId, mandateId);
    return mandateView(mandate, versions, new Date());
  }

  /** The owner's mandates, each with its approved version only. */
  async list(ownerId: string): Promise<MandateView[]> {
    const rows = await this.repo.list(ownerId);
    const active = await this.repo.activeVersions(rows.map((r) => r.id));
    const now = new Date();
    return rows.map((m) => {
      const v = active.get(m.id);
      return mandateView(m, v ? [v] : [], now);
    });
  }

  async usage(ownerId: string, mandateId: string): Promise<MandateUsageView> {
    const { jobs } = await this.repo.jobsToday(ownerId, mandateId);
    return {
      inferenceUsd: usd(jobs.reduce((s, j) => s + chargedMicros(j), 0n)),
      lossUsd: usd(jobs.reduce((s, j) => s + j.lossMicros, 0n)),
      running: jobs.filter((j) => j.status === 'running').length,
      jobs: jobs.map(jobView),
    };
  }

  /**
   * Settles the terms: research by default, permissions never widened, a
   * gated rules version the owner may use, params inside its schema and
   * assets the run is limited to.
   */
  private async terms(
    ownerId: string,
    input: MandateTermsInput,
    now: Date,
  ): Promise<MandateTerms> {
    const { mode, permissions } = resolvePermissions(
      input.mode,
      input.permissions,
    );
    const expiresAt = new Date(input.expiresAt);
    checkExpiry(expiresAt, now);
    const version = await this.versions
      .getVersionFor(input.strategyVersionId, ownerId)
      .catch((e: unknown) => {
        if (e instanceof NotFoundException) throw new MandateStrategyError();
        throw e;
      });
    if (
      !version.gateReport?.passed ||
      version.gateReport.hash !== version.sha256 ||
      version.status === 'draft' ||
      version.status === 'retired'
    )
      throw new MandateStrategyError();
    const assets = [...new Set(input.assets.map((a) => a.toUpperCase()))];
    let params;
    try {
      params = resolveParams(version.paramsSchema, input.params, assets);
    } catch (e) {
      if (e instanceof StrategyError) throw new InvalidMandateError(e.message);
      throw e;
    }
    return {
      mode,
      permissions,
      strategyVersionId: version.id,
      assets,
      params,
      dailyInferenceMicros: micros(input.dailyInferenceUsd),
      dailyLossMicros: micros(input.dailyLossUsd),
      cadenceSeconds: input.cadenceSeconds,
      maxConcurrent: input.maxConcurrent,
      expiresAt,
    };
  }
}

function micros(value: string): bigint {
  try {
    return parseUiAmount(value, USD_DECIMALS);
  } catch (e) {
    if (e instanceof InvalidAmountError)
      throw new InvalidMandateError(`Invalid USD amount: ${value}`);
    throw e;
  }
}

function usd(raw: bigint): string {
  return formatRaw(raw, USD_DECIMALS);
}

function versionView(v: MandateVersionRow): MandateVersionView {
  return {
    version: v.version,
    status: v.status,
    mode: v.mode,
    permissions: v.permissions,
    strategyVersionId: v.strategyVersionId,
    assets: v.assets,
    params: v.params,
    dailyInferenceUsd: usd(v.dailyInferenceMicros),
    dailyLossUsd: usd(v.dailyLossMicros),
    cadenceSeconds: v.cadenceSeconds,
    maxConcurrent: v.maxConcurrent,
    expiresAt: v.expiresAt.toISOString(),
    proposalExpiresAt: v.proposalExpiresAt.toISOString(),
    approvedAt: v.approvedAt?.toISOString() ?? null,
    createdAt: v.createdAt.toISOString(),
  };
}

function mandateView(
  m: MandateRow,
  versions: MandateVersionRow[],
  now: Date,
): MandateView {
  const active = versions.find((v) => v.version === m.activeVersion);
  return {
    id: m.id,
    name: m.name,
    status: m.status,
    expired:
      m.status === 'active' &&
      !!active &&
      active.expiresAt.getTime() <= now.getTime(),
    activeVersion: m.activeVersion,
    revision: m.revision,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    revokedAt: m.revokedAt?.toISOString() ?? null,
    versions: versions.map(versionView),
  };
}

function jobView(j: MandateJobRow): MandateJobView {
  return {
    id: j.id,
    version: j.mandateVersion,
    permission: j.permission,
    status: j.status,
    inferenceUsd: usd(chargedMicros(j)),
    lossUsd: usd(j.lossMicros),
    failure: j.failure,
    startedAt: j.startedAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
  };
}
