import type { ZodType } from 'zod';

export type LlmProviderName = 'gemini' | 'openai' | 'anthropic' | 'fallback';

export interface LlmModelSet {
  fast: string;
  reasoning: string;
  embedding: string;
}

export interface LlmUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costEstimate?: number;
  latencyMs?: number;
}

export interface LlmTextRequest {
  prompt: string;
  system?: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  purpose?: string;
}

export interface LlmJsonRequest<T> extends LlmTextRequest {
  schema: ZodType<T>;
  fallback?: T;
}

export interface LlmEmbeddingRequest {
  input: string | string[];
  model?: string;
  purpose?: string;
}

export interface LlmTextResult {
  provider: LlmProviderName;
  model: string;
  text: string;
  usage?: LlmUsage;
  raw?: unknown;
}

export interface LlmJsonResult<T> extends LlmTextResult {
  data: T;
}

export interface LlmEmbeddingResult {
  provider: LlmProviderName;
  model: string;
  embedding: number[];
  usage?: LlmUsage;
  raw?: unknown;
}

export interface LlmProvider {
  provider: LlmProviderName;
  models: LlmModelSet;
  generateText(request: LlmTextRequest): Promise<LlmTextResult>;
  generateJson<T>(request: LlmJsonRequest<T>): Promise<LlmJsonResult<T>>;
  embed(request: LlmEmbeddingRequest): Promise<LlmEmbeddingResult>;
}

export interface LlmCallCreateData {
  provider: string;
  model: string;
  purpose?: string | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cost_estimate?: number | null;
  latency_ms?: number | null;
  status: string;
  request_hash?: string | null;
}

export interface LlmCallWriter {
  llm_call: {
    create(args: { data: LlmCallCreateData }): Promise<unknown> | unknown;
  };
}
