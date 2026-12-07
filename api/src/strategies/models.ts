import OpenAI from 'openai';
import type { ModelMessage, StrategyModel } from './author';

/**
 * A model behind any OpenAI-compatible chat completions API: OpenAI itself,
 * or a gateway that serves many providers' models under one key (OpenRouter,
 * Together, Groq, a self-hosted vLLM). Pass the gateway's base URL and the
 * model id it uses, such as `anthropic/claude-sonnet-5-5`.
 */
export function chatCompletionsModel(options: {
  model: string;
  apiKey: string;
  baseURL?: string;
  /** Recorded label; defaults to the model id. */
  id?: string;
  timeoutMs?: number;
}): StrategyModel {
  const client = new OpenAI({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    timeout: options.timeoutMs ?? 180_000,
    maxRetries: 2,
  });
  return {
    id: options.id ?? options.model,
    async complete(messages: ModelMessage[]) {
      const completion = await client.chat.completions.create({
        model: options.model,
        messages,
      });
      return {
        text: completion.choices[0]?.message?.content ?? '',
        inputTokens: completion.usage?.prompt_tokens,
        outputTokens: completion.usage?.completion_tokens,
      };
    },
  };
}
