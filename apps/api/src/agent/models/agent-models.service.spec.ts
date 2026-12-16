import { BadRequestException } from '@nestjs/common';
import { AgentUsageLimit } from '../../common/rate-limit';
import { AgentModelService } from './agent-models.service';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const env = {
  OPENAI_API_KEY: 'sk-test',
  OPENAI_MODEL: 'gpt-5-mini',
  CENCORI_API_KEY: 'csk-test',
  AGENT_MODELS: ['fast', 'gpt-5.5', 'claude-sonnet', 'claude-opus', 'grok'],
  AGENT_CHAT_GATEWAY: 'cencori',
  AGENT_MESSAGE_MAX_USD: 0.5,
};

function setup(
  overrides: Record<string, unknown> = {},
  saved: string | null = null,
) {
  const repository = {
    find: jest.fn().mockResolvedValue(saved),
    save: jest.fn().mockResolvedValue(undefined),
  };
  const usage = new AgentUsageLimit();
  const cencoriModels = jest.fn((model: string) => ({
    id: `cencori/${model}`,
    model,
    parallelToolCalls: true,
    turn: jest.fn(),
  }));
  const service = new AgentModelService(
    { ...env, ...overrides } as never,
    repository as never,
    usage,
    cencoriModels as never,
  );
  return { service, repository, usage, cencoriModels };
}

describe('AgentModelService', () => {
  it('uses a requested id, then the saved choice, then the default', async () => {
    const { service } = setup({}, 'claude-opus');
    await expect(
      service.resolve('user-1', 'claude-sonnet'),
    ).resolves.toMatchObject({
      id: 'claude-sonnet',
    });
    await expect(service.resolve('user-1')).resolves.toMatchObject({
      id: 'claude-opus',
    });
    await expect(service.resolve(undefined)).resolves.toMatchObject({
      id: 'fast',
    });
  });

  it('refuses unknown, disabled and raw model names with a 400', async () => {
    const { service } = setup({ AGENT_MODELS: ['fast', 'gpt-5.5'] });
    for (const requested of ['claude-opus', 'gpt-4o', 'claude-opus-5-5', ''])
      await expect(service.resolve('user-1', requested)).rejects.toBeInstanceOf(
        BadRequestException,
      );
  });

  it('quietly falls back when the saved model was switched off', async () => {
    const { service } = setup({ AGENT_MODELS: ['fast'] }, 'claude-opus');
    await expect(service.resolve('user-1')).resolves.toMatchObject({
      id: 'fast',
    });
  });

  it('falls back to the default when the preference cannot be read', async () => {
    const { service, repository } = setup();
    repository.find.mockRejectedValue(new Error('db down'));
    await expect(service.resolve('user-1')).resolves.toMatchObject({
      id: 'fast',
    });
  });

  it('saves only enabled catalog ids', async () => {
    const { service, repository } = setup();
    await expect(
      service.savePreference('user-1', 'claude-opus'),
    ).resolves.toMatchObject({ selected: 'claude-opus' });
    expect(repository.save).toHaveBeenCalledWith('user-1', 'claude-opus');
    await expect(
      service.savePreference('user-1', 'gpt-4o'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('lists enabled models with the wallet allowance left', async () => {
    const { service, usage } = setup(
      { AGENT_MODELS: [...env.AGENT_MODELS, 'gemini-hydrogen', 'gemini-neon'] },
      'gemini-neon',
    );
    usage.assertAllowed('wallet-1', undefined, 6);
    const overview = await service.overview('user-1', 'wallet-1');
    expect(
      overview.models.map((model) => [model.id, model.providerName]),
    ).toEqual([
      ['fast', 'OpenAI'],
      ['gpt-5.5', 'OpenAI'],
      ['claude-sonnet', 'Anthropic'],
      ['claude-opus', 'Anthropic'],
      ['gemini-hydrogen', 'Google'],
      ['gemini-neon', 'Google'],
      ['grok', 'xAI'],
    ]);
    expect(overview).toMatchObject({
      selected: 'gemini-neon',
      defaultModel: 'fast',
      allowance: { limit: 200, used: 6, remaining: 194 },
    });
    expect(overview.models[0]).not.toHaveProperty('gatewayModel');
  });

  it('builds every model on the shared Cencori factory, once', () => {
    const { service, cencoriModels } = setup();
    const opus = service.entry('claude-opus');
    expect(service.chatModel(opus)).toBe(service.chatModel(opus));
    expect(cencoriModels).toHaveBeenCalledTimes(1);
    expect(cencoriModels).toHaveBeenCalledWith('claude-opus-5-5');
    expect(service.maxMessageUsd).toBe(0.5);
  });

  it('runs on OpenAI directly with no new env, even when a Cencori key is set', () => {
    const { service, cencoriModels } = setup({
      AGENT_MODELS: undefined,
      AGENT_CHAT_GATEWAY: undefined,
      AGENT_MESSAGE_MAX_USD: undefined,
    });
    expect(service.enabled().map((entry) => entry.id)).toEqual(['fast']);
    const model = service.chatModel(service.entry('fast'));
    expect(model).toMatchObject({
      id: 'openai/gpt-5-mini',
      model: 'gpt-5-mini',
    });
    expect(cencoriModels).not.toHaveBeenCalled();
    expect(service.maxMessageUsd).toBe(1);
  });

  it('has no chat model without any key', () => {
    const { service } = setup({
      OPENAI_API_KEY: undefined,
      CENCORI_API_KEY: undefined,
    });
    expect(service.chatModel(service.entry('fast'))).toBeNull();
  });
});
