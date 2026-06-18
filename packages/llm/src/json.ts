import { createHash } from 'node:crypto';
import { z, type ZodTypeAny, type ZodType } from 'zod';

export class LlmJsonParseError extends Error {
  override name = 'LlmJsonParseError';
}

export function normalizeJsonText(input: string): string {
  const trimmed = input.trim().replace(/^\uFEFF/, '');
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

export function extractJsonText(input: string): string {
  const normalized = normalizeJsonText(input);
  try {
    JSON.parse(normalized);
    return normalized;
  } catch {
    const firstBrace = normalized.indexOf('{');
    const lastBrace = normalized.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      return normalized.slice(firstBrace, lastBrace + 1);
    }

    const firstBracket = normalized.indexOf('[');
    const lastBracket = normalized.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
      return normalized.slice(firstBracket, lastBracket + 1);
    }

    return normalized;
  }
}

export function parseLlmJson<T>(input: string, schema: ZodType<T>): T {
  const candidate = extractJsonText(input);
  try {
    const parsed = JSON.parse(candidate) as unknown;
    return schema.parse(parsed);
  } catch (error) {
    if (error instanceof Error) {
      throw new LlmJsonParseError(`Failed to parse LLM JSON: ${error.message}`);
    }
    throw new LlmJsonParseError('Failed to parse LLM JSON');
  }
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(normalizeValue(value));
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeValue(entry));
  }

  if (value && typeof value === 'object') {
    if (value instanceof Date) {
      return value.toISOString();
    }

    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left.localeCompare(right),
    );
    return Object.fromEntries(entries.map(([key, entry]) => [key, normalizeValue(entry)]));
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  return value;
}

export function createRequestHash(parts: unknown[]): string {
  const hash = createHash('sha256');
  hash.update(stableStringify(parts));
  return hash.digest('hex');
}

export function createDeterministicSchemaValue<T>(schema: ZodType<T>, seed: string): T {
  return buildValue(schema as ZodTypeAny, seed, 0) as T;
}

function buildValue(schema: ZodTypeAny, seed: string, depth: number): unknown {
  if (depth > 8) {
    return null;
  }

  const def = schema._def as { typeName?: string; [key: string]: unknown };
  switch (def.typeName) {
    case z.ZodFirstPartyTypeKind.ZodString:
      return buildString(seed);
    case z.ZodFirstPartyTypeKind.ZodNumber:
    case z.ZodFirstPartyTypeKind.ZodBigInt:
      return buildNumber(seed);
    case z.ZodFirstPartyTypeKind.ZodBoolean:
      return buildBoolean(seed);
    case z.ZodFirstPartyTypeKind.ZodDate:
      return new Date(1704067200000 + buildNumber(seed) * 86400000);
    case z.ZodFirstPartyTypeKind.ZodLiteral:
      return def.value;
    case z.ZodFirstPartyTypeKind.ZodEnum: {
      const values = def.values as string[];
      return values[buildNumber(seed) % values.length] ?? values[0];
    }
    case z.ZodFirstPartyTypeKind.ZodNativeEnum: {
      const values = Object.values(def.values as Record<string, string | number>).filter(
        (value) => typeof value === 'string' || typeof value === 'number',
      );
      return values[buildNumber(seed) % values.length] ?? values[0];
    }
    case z.ZodFirstPartyTypeKind.ZodArray: {
      const itemSchema = def.type as ZodTypeAny;
      return [buildValue(itemSchema, `${seed}:0`, depth + 1)];
    }
    case z.ZodFirstPartyTypeKind.ZodObject: {
      const shape = typeof def.shape === 'function' ? (def.shape as () => Record<string, ZodTypeAny>)() : {};
      const entries = Object.entries(shape).map(([key, value]) => [key, buildValue(value, `${seed}:${key}`, depth + 1)]);
      return Object.fromEntries(entries);
    }
    case z.ZodFirstPartyTypeKind.ZodOptional:
    case z.ZodFirstPartyTypeKind.ZodNullable:
    case z.ZodFirstPartyTypeKind.ZodDefault:
    case z.ZodFirstPartyTypeKind.ZodCatch:
    case z.ZodFirstPartyTypeKind.ZodBranded:
    case z.ZodFirstPartyTypeKind.ZodReadonly:
      return buildValue(def.innerType as ZodTypeAny, seed, depth + 1);
    case z.ZodFirstPartyTypeKind.ZodEffects:
      return buildValue(def.schema as ZodTypeAny, seed, depth + 1);
    case z.ZodFirstPartyTypeKind.ZodPipeline:
      return buildValue(def.out as ZodTypeAny, seed, depth + 1);
    case z.ZodFirstPartyTypeKind.ZodUnion: {
      const options = def.options as ZodTypeAny[];
      return buildValue(options[0] ?? z.string(), seed, depth + 1);
    }
    case z.ZodFirstPartyTypeKind.ZodDiscriminatedUnion: {
      const options = Array.from((def.options as Map<unknown, ZodTypeAny>).values());
      return buildValue(options[0] ?? z.string(), seed, depth + 1);
    }
    case z.ZodFirstPartyTypeKind.ZodTuple: {
      const items = def.items as ZodTypeAny[];
      return items.map((item, index) => buildValue(item, `${seed}:${index}`, depth + 1));
    }
    case z.ZodFirstPartyTypeKind.ZodRecord: {
      const valueType = def.valueType as ZodTypeAny | undefined;
      return valueType ? { item: buildValue(valueType, `${seed}:item`, depth + 1) } : {};
    }
    case z.ZodFirstPartyTypeKind.ZodMap: {
      const valueType = def.valueType as ZodTypeAny | undefined;
      return valueType ? new Map([['item', buildValue(valueType, `${seed}:item`, depth + 1)]]) : new Map();
    }
    case z.ZodFirstPartyTypeKind.ZodSet: {
      const valueType = def.valueType as ZodTypeAny | undefined;
      return valueType ? new Set([buildValue(valueType, `${seed}:item`, depth + 1)]) : new Set();
    }
    case z.ZodFirstPartyTypeKind.ZodPromise:
      return Promise.resolve(buildValue(def.type as ZodTypeAny, seed, depth + 1));
    case z.ZodFirstPartyTypeKind.ZodLazy:
      return buildValue((def.getter as () => ZodTypeAny)(), seed, depth + 1);
    case z.ZodFirstPartyTypeKind.ZodNull:
      return null;
    case z.ZodFirstPartyTypeKind.ZodUndefined:
      return undefined;
    case z.ZodFirstPartyTypeKind.ZodAny:
    case z.ZodFirstPartyTypeKind.ZodUnknown:
      return buildString(seed);
    default:
      return buildString(seed);
  }
}

function buildString(seed: string): string {
  const digest = createHash('sha256').update(seed).digest('hex').slice(0, 12);
  return `fallback-${digest}`;
}

function buildNumber(seed: string): number {
  const digest = createHash('sha256').update(seed).digest();
  return digest.readUInt32BE(0) % 101;
}

function buildBoolean(seed: string): boolean {
  const digest = createHash('sha256').update(seed).digest();
  return (digest[0] & 1) === 0;
}
