import { config } from 'dotenv';
import { z } from 'zod';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load root .env (5 levels up from packages/config/src/)
config({ path: resolve(__dirname, '../../../.env') });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  API_PORT: z
    .string()
    .optional()
    .default('3001')
    .transform((v) => parseInt(v, 10)),
  NEXT_PUBLIC_API_BASE_URL: z.string().optional().default('http://localhost:3001'),

  // LLM — optional
  LLM_DEFAULT_PROVIDER: z.string().optional().default('gemini'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_FAST_MODEL: z.string().optional(),
  GEMINI_REASONING_MODEL: z.string().optional(),
  GEMINI_EMBEDDING_MODEL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_FAST_MODEL: z.string().optional(),
  OPENAI_REASONING_MODEL: z.string().optional(),
  OPENAI_EMBEDDING_MODEL: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_FAST_MODEL: z.string().optional(),
  ANTHROPIC_REASONING_MODEL: z.string().optional(),

  // Cloudflare R2 — optional
  CLOUDFLARE_R2_ACCOUNT_ID: z.string().optional(),
  CLOUDFLARE_R2_ACCESS_KEY_ID: z.string().optional(),
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: z.string().optional(),
  CLOUDFLARE_R2_BUCKET: z.string().optional(),
  CLOUDFLARE_R2_PUBLIC_BASE_URL: z.string().optional(),

  // Instagram — optional
  INSTAGRAM_ACCESS_TOKEN: z.string().optional(),
  INSTAGRAM_BUSINESS_ACCOUNT_ID: z.string().optional(),

  // Astro — optional
  ASTRO_CONTENT_DIR: z.string().optional(),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:');
  console.error(parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
