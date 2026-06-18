import { env } from '@devbrief/config';
import { createAnthropicLlmProvider } from './providers/anthropic.js';
import { createFallbackLlmProvider } from './providers/fallback.js';
import { createGeminiLlmProvider } from './providers/gemini.js';
import { createOpenAiLlmProvider } from './providers/openai.js';
import type { LlmModelSet, LlmProvider, LlmProviderName } from './types.js';

export interface CreateLlmProviderOptions {
  env?: typeof env;
}

export function createLlmProvider(options: CreateLlmProviderOptions = {}): LlmProvider {
  const runtimeEnv = options.env ?? env;
  const providerName = normalizeProviderName(runtimeEnv.LLM_DEFAULT_PROVIDER);

  switch (providerName) {
    case 'gemini':
      return runtimeEnv.GEMINI_API_KEY
        ? createGeminiLlmProvider({
            apiKey: runtimeEnv.GEMINI_API_KEY,
            models: createGeminiModels(runtimeEnv),
          })
        : createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
    case 'openai':
      return runtimeEnv.OPENAI_API_KEY
        ? createOpenAiLlmProvider({
            apiKey: runtimeEnv.OPENAI_API_KEY,
            models: createOpenAiModels(runtimeEnv),
          })
        : createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
    case 'anthropic':
      return runtimeEnv.ANTHROPIC_API_KEY
        ? createAnthropicLlmProvider({
            apiKey: runtimeEnv.ANTHROPIC_API_KEY,
            models: createAnthropicModels(runtimeEnv),
          })
        : createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
    case 'fallback':
    default:
      return createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
  }
}

export function createConfiguredLlmProvider(providerName: LlmProviderName, options: CreateLlmProviderOptions = {}): LlmProvider {
  const runtimeEnv = options.env ?? env;

  switch (providerName) {
    case 'gemini':
      return runtimeEnv.GEMINI_API_KEY
        ? createGeminiLlmProvider({
            apiKey: runtimeEnv.GEMINI_API_KEY,
            models: createGeminiModels(runtimeEnv),
          })
        : createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
    case 'openai':
      return runtimeEnv.OPENAI_API_KEY
        ? createOpenAiLlmProvider({
            apiKey: runtimeEnv.OPENAI_API_KEY,
            models: createOpenAiModels(runtimeEnv),
          })
        : createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
    case 'anthropic':
      return runtimeEnv.ANTHROPIC_API_KEY
        ? createAnthropicLlmProvider({
            apiKey: runtimeEnv.ANTHROPIC_API_KEY,
            models: createAnthropicModels(runtimeEnv),
          })
        : createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
    case 'fallback':
      return createFallbackLlmProvider({ models: createFallbackModels(runtimeEnv) });
  }
}

function normalizeProviderName(value: string | undefined | null): LlmProviderName {
  switch ((value ?? 'gemini').toLowerCase()) {
    case 'gemini':
      return 'gemini';
    case 'openai':
      return 'openai';
    case 'anthropic':
      return 'anthropic';
    case 'fallback':
      return 'fallback';
    default:
      return 'fallback';
  }
}

function createGeminiModels(runtimeEnv: typeof env): Partial<LlmModelSet> {
  return {
    fast: runtimeEnv.GEMINI_FAST_MODEL ?? undefined,
    reasoning: runtimeEnv.GEMINI_REASONING_MODEL ?? undefined,
    embedding: runtimeEnv.GEMINI_EMBEDDING_MODEL ?? undefined,
  };
}

function createOpenAiModels(runtimeEnv: typeof env): Partial<LlmModelSet> {
  return {
    fast: runtimeEnv.OPENAI_FAST_MODEL ?? undefined,
    reasoning: runtimeEnv.OPENAI_REASONING_MODEL ?? undefined,
    embedding: runtimeEnv.OPENAI_EMBEDDING_MODEL ?? undefined,
  };
}

function createAnthropicModels(runtimeEnv: typeof env): Partial<LlmModelSet> {
  return {
    fast: runtimeEnv.ANTHROPIC_FAST_MODEL ?? undefined,
    reasoning: runtimeEnv.ANTHROPIC_REASONING_MODEL ?? undefined,
    embedding: runtimeEnv.ANTHROPIC_REASONING_MODEL ?? undefined,
  };
}

function createFallbackModels(runtimeEnv: typeof env): Partial<LlmModelSet> {
  return {
    fast: runtimeEnv.LLM_DEFAULT_PROVIDER ? `fallback-${runtimeEnv.LLM_DEFAULT_PROVIDER}-fast` : undefined,
    reasoning: runtimeEnv.LLM_DEFAULT_PROVIDER ? `fallback-${runtimeEnv.LLM_DEFAULT_PROVIDER}-reasoning` : undefined,
    embedding: runtimeEnv.LLM_DEFAULT_PROVIDER ? `fallback-${runtimeEnv.LLM_DEFAULT_PROVIDER}-embedding` : undefined,
  };
}
