import { createHash } from 'node:crypto';
import { createDeterministicSchemaValue } from '../json.js';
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

export interface FallbackProviderOptions {
  models?: Partial<LlmModelSet>;
}

const FALLBACK_MODELS: LlmModelSet = {
  fast: 'fallback-fast',
  reasoning: 'fallback-reasoning',
  embedding: 'fallback-embedding',
};

export function createFallbackLlmProvider(options: FallbackProviderOptions = {}): LlmProvider {
  const models: LlmModelSet = {
    fast: options.models?.fast ?? FALLBACK_MODELS.fast,
    reasoning: options.models?.reasoning ?? FALLBACK_MODELS.reasoning,
    embedding: options.models?.embedding ?? FALLBACK_MODELS.embedding,
  };

  return {
    provider: 'fallback',
    models,
    async generateText(request: LlmTextRequest): Promise<LlmTextResult> {
      const model = request.model ?? models.reasoning;
      const digest = hashPayload([request.system ?? null, request.prompt, model]).slice(0, 16);
      return {
        provider: 'fallback',
        model,
        text: `fallback:${digest}`,
      };
    },
    async generateJson<T>(request: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
      const model = request.model ?? models.reasoning;
      const seed = hashPayload([request.system ?? null, request.prompt, model]);
      const data = request.fallback ?? createDeterministicSchemaValue(request.schema, seed);
      const parsed = request.schema.parse(data);
      return {
        provider: 'fallback',
        model,
        text: JSON.stringify(parsed),
        data: parsed,
      };
    },
    async embed(request: LlmEmbeddingRequest): Promise<LlmEmbeddingResult> {
      const model = request.model ?? models.embedding;
      const vectors = Array.isArray(request.input) ? request.input : [request.input];
      const embedding = vectors.flatMap((entry, index) => hashToEmbedding(`${model}:${index}:${entry}`));
      return {
        provider: 'fallback',
        model,
        embedding,
      };
    },
  };
}

function hashPayload(parts: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function hashToEmbedding(seed: string): number[] {
  const digest = createHash('sha256').update(seed).digest();
  return Array.from({ length: 8 }, (_, index) => roundUnit(digest[index] / 255));
}

function roundUnit(value: number): number {
  return Math.round(value * 1000) / 1000;
}
