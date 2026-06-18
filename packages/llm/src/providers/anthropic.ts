import { parseLlmJson } from '../json.js';
import type {
  LlmEmbeddingRequest,
  LlmEmbeddingResult,
  LlmJsonRequest,
  LlmJsonResult,
  LlmModelSet,
  LlmProvider,
  LlmTextRequest,
  LlmTextResult,
} from '../types.js';

export interface AnthropicProviderOptions {
  apiKey: string;
  models?: Partial<LlmModelSet>;
}

const ANTHROPIC_DEFAULT_MODELS: LlmModelSet = {
  fast: 'claude-3-5-haiku-latest',
  reasoning: 'claude-3-5-sonnet-latest',
  embedding: 'claude-3-5-sonnet-latest',
};

export function createAnthropicLlmProvider(options: AnthropicProviderOptions): LlmProvider {
  const models: LlmModelSet = {
    fast: options.models?.fast ?? ANTHROPIC_DEFAULT_MODELS.fast,
    reasoning: options.models?.reasoning ?? ANTHROPIC_DEFAULT_MODELS.reasoning,
    embedding: options.models?.embedding ?? ANTHROPIC_DEFAULT_MODELS.embedding,
  };

  return {
    provider: 'anthropic',
    models,
    async generateText(request: LlmTextRequest): Promise<LlmTextResult> {
      const model = request.model ?? models.reasoning;
      const Anthropic = await import('@anthropic-ai/sdk');
      const client = new Anthropic.default({ apiKey: options.apiKey });
      const response = await client.messages.create({
        model,
        max_tokens: request.maxOutputTokens ?? 1024,
        temperature: request.temperature,
        system: request.system,
        messages: [{ role: 'user', content: request.prompt }],
      });
      const text = response.content
        .map((part) => ('text' in part ? part.text : ''))
        .join('')
        .trim();
      return { provider: 'anthropic', model, text, raw: response };
    },
    async generateJson<T>(request: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
      const model = request.model ?? models.reasoning;
      const Anthropic = await import('@anthropic-ai/sdk');
      const client = new Anthropic.default({ apiKey: options.apiKey });
      const response = await client.messages.create({
        model,
        max_tokens: request.maxOutputTokens ?? 1024,
        temperature: request.temperature,
        system: request.system,
        messages: [{ role: 'user', content: request.prompt }],
      });
      const text = response.content
        .map((part) => ('text' in part ? part.text : ''))
        .join('')
        .trim();
      const data = parseLlmJson(text, request.schema);
      return { provider: 'anthropic', model, text, data, raw: response };
    },
    async embed(request: LlmEmbeddingRequest): Promise<LlmEmbeddingResult> {
      const model = request.model ?? models.embedding;
      return {
        provider: 'anthropic',
        model,
        embedding: [],
        raw: {
          error: 'Embeddings are not supported by the Anthropic adapter in this scaffold.',
          input: request.input,
        },
      };
    },
  };
}
