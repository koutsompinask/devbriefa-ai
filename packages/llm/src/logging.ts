import { createRequestHash } from './json.js';
import type { LlmCallCreateData, LlmCallWriter } from './types.js';

export interface RunLoggedLlmCallOptions<T> {
  client?: LlmCallWriter | null;
  provider: string;
  model: string;
  purpose?: string;
  request: unknown;
  execute: () => Promise<T>;
  status?: (result: T) => string;
  tokens?: (result: T) => Partial<Pick<LlmCallCreateData, 'input_tokens' | 'output_tokens' | 'cost_estimate'>>;
}

export async function runLoggedLlmCall<T>(options: RunLoggedLlmCallOptions<T>): Promise<T> {
  const startedAt = Date.now();
  const requestHash = createRequestHash([options.provider, options.model, options.purpose ?? null, options.request]);

  try {
    const result = await options.execute();
    await writeLlmCallSafely(options.client, {
      provider: options.provider,
      model: options.model,
      purpose: options.purpose ?? null,
      input_tokens: null,
      output_tokens: null,
      cost_estimate: null,
      latency_ms: Date.now() - startedAt,
      status: options.status?.(result) ?? 'succeeded',
      request_hash: requestHash,
      ...(options.tokens?.(result) ?? {}),
    });
    return result;
  } catch (error) {
    await writeLlmCallSafely(options.client, {
      provider: options.provider,
      model: options.model,
      purpose: options.purpose ?? null,
      input_tokens: null,
      output_tokens: null,
      cost_estimate: null,
      latency_ms: Date.now() - startedAt,
      status: 'failed',
      request_hash: requestHash,
    });
    throw error;
  }
}

async function writeLlmCallSafely(client: LlmCallWriter | null | undefined, data: LlmCallCreateData): Promise<void> {
  if (!client) {
    return;
  }

  try {
    await client.llm_call.create({ data });
  } catch {
    // Logging must not mask the provider result or the original provider failure.
  }
}
