import { PrismaClient } from './generated/client/index.js';

// Singleton guard against hot-reload creating duplicate clients
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env['NODE_ENV'] === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env['NODE_ENV'] !== 'production') {
  globalForPrisma.prisma = prisma;
}

// Re-export Prisma-generated enums, types, and namespace
export {
  Prisma,
  WorkflowRunState,
  StepStatus,
  VerificationStatus,
  ContentStatus,
} from './generated/client/index.js';

export type {
  workflow_run,
  workflow_step,
  source,
  raw_source_item,
  news_item_source,
  news_item,
  weekly_brief,
  brief_story,
  content_asset,
  llm_call,
  publishing_record,
} from './generated/client/index.js';
