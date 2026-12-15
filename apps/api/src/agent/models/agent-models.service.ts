import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import {
  AGENT_MODELS,
  type AgentModels,
} from '../../agent-loop/agent-loop.module';
import { openAICompatibleModel } from '../../agent-loop/openai-compatible';
import type { ChatModel } from '../../agent-loop/types';
import { AgentUsageLimit, type AgentAllowance } from '../../common/rate-limit';
import {
  buildCatalog,
  isAgentModelId,
  PROVIDER_NAMES,
  type AgentModelCatalog,
  type AgentModelEntry,
  type AgentModelId,
} from './catalog';
import { AgentModelRepository } from './agent-model.repository';

export const OPENAI_BASE_URL = 'https://api.openai.com/v1';

/** What `GET /agent/models` returns. */
export interface AgentModelsResponse {
  models: (Pick<
    AgentModelEntry,
    'id' | 'label' | 'provider' | 'weight' | 'canAuthor'
  > & {
    /** Display name for the provider, so clients keep no list of their own. */
    providerName: string;
  })[];
  /** The model a message without `model` uses for this user. */
  selected: AgentModelId;
  defaultModel: AgentModelId;
  /** Null without a wallet to count against. */
  allowance: AgentAllowance | null;
}

/** What chat needs from the catalog; tests pass a fake. */
export interface ChatModelSource {
  /** Requested id, else the user's saved choice, else the default. Unknown or disabled requested ids are a 400. */
  resolve(
    userId: string | undefined,
    requested?: string,
  ): Promise<AgentModelEntry>;
  /** Null when no gateway key is set. */
  chatModel(entry: AgentModelEntry): ChatModel | null;
  /** Hard USD cap on one message. */
  readonly maxMessageUsd: number;
}

@Injectable()
export class AgentModelService implements ChatModelSource {
  private readonly logger = new Logger(AgentModelService.name);
  readonly catalog: AgentModelCatalog;
  readonly maxMessageUsd: number;
  private readonly built = new Map<AgentModelId, ChatModel>();

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly repository: AgentModelRepository,
    private readonly usage: AgentUsageLimit,
    @Optional()
    @Inject(AGENT_MODELS)
    private readonly cencoriModels?: AgentModels,
  ) {
    this.catalog = buildCatalog({
      models: env.AGENT_MODELS ?? ['fast'],
      gateway: env.AGENT_CHAT_GATEWAY ?? 'openai',
      fastModel: env.OPENAI_MODEL || 'gpt-5-mini',
      hasOpenAIKey: Boolean(env.OPENAI_API_KEY?.trim()),
      hasCencoriKey: Boolean(env.CENCORI_API_KEY?.trim() && cencoriModels),
    });
    this.maxMessageUsd = env.AGENT_MESSAGE_MAX_USD ?? 1;
    for (const { id, reason } of this.catalog.blocked)
      this.logger.warn(`AGENT_MODELS lists ${id}, which stays off: ${reason}`);
    if (
      env.AGENT_CHAT_GATEWAY === 'cencori' &&
      this.catalog.gateway !== 'cencori'
    )
      this.logger.warn(
        'AGENT_CHAT_GATEWAY=cencori without CENCORI_API_KEY: chat stays on OpenAI with OpenAI models only',
      );
  }

  enabled(): AgentModelEntry[] {
    return this.catalog.entries.filter((entry) => entry.enabled);
  }

  /** A requested id must be enabled; it is never passed through as a model name. */
  entry(id: string): AgentModelEntry {
    const entry = this.catalog.entries.find(
      (item) => item.id === id && item.enabled,
    );
    if (!entry)
      throw new BadRequestException(
        `model must be one of: ${this.enabled()
          .map((item) => item.id)
          .join(', ')}`,
      );
    return entry;
  }

  async resolve(
    userId: string | undefined,
    requested?: string,
  ): Promise<AgentModelEntry> {
    if (requested != null) return this.entry(requested);
    const saved = userId ? await this.saved(userId) : null;
    // A saved model that was switched off since falls back quietly.
    const entry = saved
      ? this.catalog.entries.find((item) => item.id === saved && item.enabled)
      : undefined;
    return entry ?? this.entry(this.catalog.defaultId);
  }

  async savePreference(
    userId: string,
    requested: string,
  ): Promise<AgentModelsResponse> {
    const entry = this.entry(requested);
    await this.repository.save(userId, entry.id);
    return this.overview(userId, undefined, entry.id);
  }

  async overview(
    userId: string,
    walletAddress?: string,
    selected?: AgentModelId,
  ): Promise<AgentModelsResponse> {
    return {
      models: this.enabled().map(
        ({ id, label, provider, weight, canAuthor }) => ({
          id,
          label,
          provider,
          providerName: PROVIDER_NAMES[provider],
          weight,
          canAuthor,
        }),
      ),
      selected: selected ?? (await this.resolve(userId)).id,
      defaultModel: this.catalog.defaultId,
      allowance: walletAddress ? this.usage.status(walletAddress) : null,
    };
  }

  chatModel(entry: AgentModelEntry): ChatModel | null {
    const cached = this.built.get(entry.id);
    if (cached) return cached;
    let model: ChatModel | null = null;
    if (this.catalog.gateway === 'cencori' && this.cencoriModels)
      // One factory per process, so chat shares the project's rate limiter
      // with every other agent-loop caller.
      model = this.cencoriModels(entry.gatewayModel);
    else if (this.catalog.gateway === 'openai' && entry.provider === 'openai')
      model = openAICompatibleModel({
        model: entry.gatewayModel,
        id: `openai/${entry.gatewayModel}`,
        baseURL: OPENAI_BASE_URL,
        apiKey: this.env.OPENAI_API_KEY!,
        maxTokensField: 'max_completion_tokens',
        // OpenAI reports tokens, not dollars: price them so the message cap holds.
        prices: entry.prices,
      });
    if (model) this.built.set(entry.id, model);
    return model;
  }

  private async saved(userId: string): Promise<string | null> {
    try {
      const saved = await this.repository.find(userId);
      return isAgentModelId(saved) ? saved : null;
    } catch (error) {
      this.logger.warn(
        `Agent model preference unavailable: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }
}
