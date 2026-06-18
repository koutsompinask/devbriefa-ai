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

export interface OpenAiProviderOptions {
  apiKey: string;
  models?: Partial<LlmModelSet>;
}

const OPENAI_DEFAULT_MODELS: LlmModelSet = {
  fast: 'gpt-4.1-mini',
  reasoning: 'gpt-4.1',
  embedding: 'text-embedding-3-small',
};

export function createOpenAiLlmProvider(options: OpenAiProviderOptions): LlmProvider {
  const models: LlmModelSet = {
    fast: options.models?.fast ?? OPENAI_DEFAULT_MODELS.fast,
    reasoning: options.models?.reasoning ?? OPENAI_DEFAULT_MODELS.reasoning,
    embedding: options.models?.embedding ?? OPENAI_DEFAULT_MODELS.embedding,
  };

  return {
    provider: 'openai',
    models,
    async generateText(request: LlmTextRequest): Promise<LlmTextResult> {
      const model = request.model ?? models.reasoning;
      const OpenAI = await import('openai');
      const client = new OpenAI.default({ apiKey: options.apiKey });
      const response = await client.chat.completions.create({
        model,
        messages: buildMessages(request),
        temperature: request.temperature,
        max_tokens: request.maxOutputTokens,
      });
      const text = response.choices[0]?.message?.content?.trim() ?? '';
      return { provider: 'openai', model, text, raw: response };
    },
    async generateJson<T>(request: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
      const model = request.model ?? models.reasoning;
      const OpenAI = await import('openai');
      const client = new OpenAI.default({ apiKey: options.apiKey });
      const response = await client.chat.completions.create({
        model,
        messages: buildMessages(request),
        temperature: request.temperature,
        max_tokens: request.maxOutputTokens,
        response_format: { type: 'json_object' },
      });
      const text = response.choices[0]?.message?.content?.trim() ?? '{}';
      const data = parseLlmJson(text, request.schema);
      return { provider: 'openai', model, text, data, raw: response };
    },
    async embed(request: LlmEmbeddingRequest): Promise<LlmEmbeddingResult> {
      const model = request.model ?? models.embedding;
      const OpenAI = await import('openai');
      const client = new OpenAI.default({ apiKey: options.apiKey });
      const response = await client.embeddings.create({
        model,
        input: request.input,
      });
      return {
        provider: 'openai',
        model,
        embedding: response.data[0]?.embedding ?? [],
        raw: response,
      };
    },
  };
}

function buildMessages(request: LlmTextRequest): Array<{ role: 'system' | 'user'; content: string }> {
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (request.system) {
    messages.push({ role: 'system', content: request.system });
  }
  messages.push({ role: 'user', content: request.prompt });
  return messages;
}
