import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { resolve } from 'node:path';
import type {
  StrategyDraftArtifact,
  StrategyDraftView,
} from '../../types/strategy-drafts';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { authorModelFor } from './author-model';
import { cachedTickers } from './history-cache';
import {
  readUniverse,
  REFERENCE_ONLY,
  type UniverseEntry,
} from './history-refresh';
import { defaultLimits, describeLimits } from './limits';
import { TokensStrategyMarket } from './market';
import { StrategyDraftStore, type DraftRow } from './strategy-drafts.store';
import { StrategyDraftWorker } from './strategy-drafts.worker';
import { StrategyVersionStore } from './strategy-versions.store';

const MAX_ASSETS = 8;
const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/;

/** A thesis or change the author cannot work with. */
export class InvalidDraftError extends BadRequestException {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDraftError';
  }
}

export interface DraftRequest {
  ownerId: string;
  threadId?: string | null;
  thesis: string;
  assets?: string[] | null;
  cadence?: string | null;
  /** A gateway model id chosen by the server, such as the chat model. */
  model?: string | null;
}

/**
 * Drafting strategies from chat: creates drafts for the worker, and shows
 * them with their rules card once gated. Paper only; nothing here signs or
 * moves money, and starting a run stays a user tap on the existing routes.
 */
@Injectable()
export class StrategyDraftService {
  constructor(
    private readonly drafts: StrategyDraftStore,
    private readonly versions: StrategyVersionStore,
    private readonly worker: StrategyDraftWorker,
    @Inject(APP_ENV) private readonly env: AppEnv,
    @Inject(TokensStrategyMarket)
    private readonly market: Pick<TokensStrategyMarket, 'resolve'>,
  ) {}

  /** Tickers the gates have history for: the only assets a draft may use. */
  draftableTickers(): string[] {
    return cachedTickers(resolve(this.env.STRATEGY_HISTORY_DIR));
  }

  /**
   * Every draftable ticker with its name, liquidity and span of history,
   * from the index the history refresh writes. A ticker the index does not
   * cover yet is listed by its ticker alone.
   */
  assetUniverse(): UniverseEntry[] {
    const dir = resolve(this.env.STRATEGY_HISTORY_DIR);
    const index = readUniverse(dir);
    return this.draftableTickers()
      .filter((ticker) => !REFERENCE_ONLY.has(ticker))
      .map(
        (ticker) =>
          index.get(ticker) ?? {
            ticker,
            name: ticker,
            liquidityUsd: null,
            from: '',
            to: '',
            sessions: 0,
          },
      );
  }

  async create(request: DraftRequest): Promise<StrategyDraftView> {
    if (!this.worker.available())
      throw new ServiceUnavailableException(
        'Strategy drafting is not available right now.',
      );
    const thesis = cleanText(request.thesis, 'thesis', 10, 1500);
    const cadence = request.cadence?.trim()
      ? cleanText(request.cadence, 'cadence', 1, 120)
      : null;
    const assets = await this.checkAssets(
      request.assets?.length ? request.assets : ['QQQ'],
    );
    const row = await this.drafts.create({
      ownerId: request.ownerId,
      threadId: request.threadId ?? null,
      thesis,
      assets,
      cadence,
      revisesVersionId: null,
      authorModel: authorModelFor(request.model),
    });
    this.worker.kick();
    return this.view(row);
  }

  /** A new draft from an existing version the owner can see, plus a change. */
  async revise(request: {
    ownerId: string;
    threadId?: string | null;
    versionId: string;
    change: string;
    model?: string | null;
  }): Promise<StrategyDraftView> {
    if (!this.worker.available())
      throw new ServiceUnavailableException(
        'Strategy drafting is not available right now.',
      );
    const change = cleanText(request.change, 'change', 5, 600);
    // Throws 404 for versions the owner cannot see.
    const view = await this.versions.versionView(
      request.versionId,
      request.ownerId,
    );
    const assets = await this.checkAssets(
      view.defaultAssets.length ? view.defaultAssets : view.card.assets,
    );
    const row = await this.drafts.create({
      ownerId: request.ownerId,
      threadId: request.threadId ?? null,
      thesis: `Change "${view.card.name}": ${change}`,
      assets,
      cadence: null,
      revisesVersionId: request.versionId,
      authorModel: authorModelFor(request.model),
    });
    this.worker.kick();
    return this.view(row);
  }

  async get(id: string, ownerId: string): Promise<StrategyDraftView> {
    return this.view(await this.drafts.get(id, ownerId));
  }

  async list(ownerId: string): Promise<StrategyDraftView[]> {
    const rows = await this.drafts.list(ownerId);
    return rows.map((r) => summary(r));
  }

  async discard(id: string, ownerId: string): Promise<StrategyDraftView> {
    return this.view(await this.drafts.discard(id, ownerId));
  }

  /**
   * A draft may use only stocks the gates have long history for AND that Oren
   * can trade as a tokenized stock, since tests and paper runs price and fill
   * through that token. History alone let ETFs like XLK through.
   */
  private async checkAssets(given: string[]): Promise<string[]> {
    const assets = [...new Set(given.map((a) => a.trim().toUpperCase()))];
    if (!assets.length || assets.length > MAX_ASSETS)
      throw new InvalidDraftError(`Use 1 to ${MAX_ASSETS} assets.`);
    const bad = assets.find((a) => !TICKER.test(a));
    if (bad) throw new InvalidDraftError(`${bad} is not a ticker.`);
    const known = new Set(this.draftableTickers());
    const missing = assets.filter((a) => !known.has(a));
    if (missing.length)
      throw new InvalidDraftError(
        `Strategies can't be tested on ${missing.join(', ')} yet: Oren has no long price history for ${missing.length > 1 ? 'them' : 'it'}. Call listStrategyAssets for the stocks that have it.`,
      );
    const refs = await this.market.resolve(assets);
    const untradable = assets.filter((a) => !refs[a]);
    if (untradable.length)
      throw new InvalidDraftError(
        `Oren can't trade ${untradable.join(', ')} as a tokenized stock, so a strategy can't hold ${untradable.length > 1 ? 'them' : 'it'}. Call listStrategyAssets for the ones it can.`,
      );
    return assets;
  }

  private async view(row: DraftRow): Promise<StrategyDraftView> {
    const base = summary(row);
    if (row.status !== 'gated' || !row.versionId) return base;
    const [card, version] = await Promise.all([
      this.versions.card(row.versionId, row.ownerId),
      this.versions.getVersionFor(row.versionId, row.ownerId),
    ]);
    const assets = version.gateReport?.assets.length
      ? version.gateReport.assets
      : row.assets;
    const limits = defaultLimits(assets);
    return {
      ...base,
      result: {
        card,
        periods: version.gateReport?.periods ?? [],
        stressYears: version.gateReport?.stressYears ?? [],
        defaultLimits: limits,
        limitLines: describeLimits(limits),
      },
    };
  }
}

/** A draft without its card, for lists and drafts not yet gated. */
function summary(row: DraftRow): StrategyDraftView {
  return {
    id: row.id,
    status: row.status,
    thesis: row.thesis,
    assets: row.assets,
    cadence: row.cadence,
    revisesVersionId: row.revisesVersionId,
    reason: row.reason,
    progress: row.progress,
    versionId: row.versionId,
    authorModel: row.authorModel,
    discarded: row.discardedAt !== null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    result: null,
  };
}

export function draftArtifact(view: StrategyDraftView): StrategyDraftArtifact {
  return {
    draftId: view.id,
    status: view.status,
    thesis: view.thesis,
    assets: view.assets,
    authorModel: view.authorModel,
    revisesVersionId: view.revisesVersionId,
  };
}

function cleanText(value: string, field: string, min: number, max: number) {
  // Control characters other than newlines never help a thesis.
  const text = [...value]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return (code < 32 && code !== 10) || code === 127 ? ' ' : ch;
    })
    .join('')
    .trim();
  if (text.length < min || text.length > max)
    throw new InvalidDraftError(
      `The ${field} must be ${min} to ${max} characters.`,
    );
  return text;
}
