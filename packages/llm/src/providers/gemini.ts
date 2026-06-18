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

export interface GeminiProviderOptions {
  apiKey: string;
  models?: Partial<LlmModelSet>;
}

const GEMINI_DEFAULT_MODELS: LlmModelSet = {
  fast: 'gemini-2.0-flash',
  reasoning: 'gemini-2.5-pro',
  embedding: 'text-embedding-004',
};

export function createGeminiLlmProvider(options: GeminiProviderOptions): LlmProvider {
  const models: LlmModelSet = {
    fast: options.models?.fast ?? GEMINI_DEFAULT_MODELS.fast,
    reasoning: options.models?.reasoning ?? GEMINI_DEFAULT_MODELS.reasoning,
    embedding: options.models?.embedding ?? GEMINI_DEFAULT_MODELS.embedding,
  };

  return {
    provider: 'gemini',
    models,
    async generateText(request: LlmTextRequest): Promise<LlmTextResult> {
      const model = request.model ?? models.reasoning;
      const { GoogleGenerativeAI } = await import('@google/generative-ai');
      const client = new GoogleGenerativeAI(options.apiKey);
      const generativeModel = client.getGenerativeModel({ model });
      const result = await generativeModel.generateContent({
        contents: [{ role: 'user', parts: [{ text: buildPrompt(request) }] }],
        generationConfig: {
          temperature: request.temperature,
          maxOutputTokens: request.maxOutputTokens,
        },
      });
      const text = result.response.text();
      return { provider: 'gemini', model, text, raw: result };
    },
    async generateJson<T>(request: LlmJsonRequest<T>): Promise<LlmJsonResult<T>> {
      const model = request.model ?? models.reasoning;
      const { GoogleGenerativeAI } = await import('@google/generative-ai');
      const client = new GoogleGenerativeAI(options.apiKey);
      const generativeModel = client.getGenerativeModel({ model });
      const result = await generativeModel.generateContent({
        contents: [{ role: 'user', parts: [{ text: buildPrompt(request) }] }],
        generationConfig: {
          temperature: request.temperature,
          maxOutputTokens: request.maxOutputTokens,
          responseMimeType: 'application/json',
        },
      });
      const text = result.response.text();
      const data = parseLlmJson(text, request.schema);
      return { provider: 'gemini', model, text, data, raw: result };
    },
    async embed(request: LlmEmbeddingRequest): Promise<LlmEmbeddingResult> {
      const model = request.model ?? models.embedding;
      const { GoogleGenerativeAI } = await import('@google/generative-ai');
      const client = new GoogleGenerativeAI(options.apiKey);
      const generativeModel = client.getGenerativeModel({ model });
      const response = await generativeModel.embedContent(Array.isArray(request.input) ? request.input.join('\n') : request.input);
      return {
        provider: 'gemini',
        model,
        embedding: response.embedding.values,
        raw: response,
      };
    },
  };
}

function buildPrompt(request: LlmTextRequest): string {
  return [request.system ? `System:\n${request.system}` : '', `User:\n${request.prompt}`].filter(Boolean).join('\n\n');
}
