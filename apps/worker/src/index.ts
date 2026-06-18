import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '@devbrief/config';
import { prisma, Prisma } from '@devbrief/db';
import { WEEKLY_BRIEF_STEPS, nextState } from '@devbrief/core';
import type { WorkflowStepName } from '@devbrief/core';
import { collectAll } from '@devbrief/sources';
import type { SourceDefinition, SourceType } from '@devbrief/sources';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ─── Step handlers ────────────────────────────────────────────────────────────

type StepHandler = (ctx: { runId: string; stepId: string }) => Promise<Record<string, unknown>>;

async function runCollecting({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  // 1. Load enabled sources from DB
  const dbSources = await prisma.source.findMany({ where: { enabled: true } });

  if (dbSources.length === 0) {
    console.warn('[worker] COLLECTING: no enabled sources — run db:seed');
    return {
      warning: 'no enabled sources — run db:seed',
      totals: { sources: 0, ok: 0, failed: 0, fetched: 0, inserted: 0, skipped: 0 },
      perSource: [],
    };
  }

  // 2. Map DB rows → SourceDefinition
  const defs: SourceDefinition[] = dbSources.map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type as SourceType,
    url: row.url,
    categories: (row.categories as string[]) ?? [],
    trustLevel: row.trust_level as 'high' | 'medium' | 'low',
    weight: row.weight,
    enabled: row.enabled,
  }));

  // 3. Collect from all sources
  console.log(`[worker] COLLECTING: fetching from ${defs.length} sources...`);
  const results = await collectAll(defs, { sinceDays: 7 });

  // 4. Persist each ok result
  const perSource: Record<string, unknown>[] = [];

  for (const result of results) {
    if (!result.ok || result.items.length === 0) {
      perSource.push({
        sourceId: result.sourceId,
        ok: result.ok,
        fetched: result.fetchedCount,
        inserted: 0,
        skipped: 0,
        error: result.error?.slice(0, 300),
        durationMs: result.durationMs,
      });
      continue;
    }

    // Build row objects. metadata_json must use Prisma.JsonNull (not JS null) for a
    // nullable JSON field; Prisma's InputJsonValue type won't accept plain null.
    const rows = result.items.map((item) => ({
      source_id: result.sourceId,
      collected_in_run_id: runId,
      external_id: item.externalId ?? null,
      title: item.title,
      url: item.url,
      author: item.author ?? null,
      published_at: item.publishedAt ?? null,
      raw_text: item.rawText ?? null,
      raw_html: item.rawHtml ?? null,
      metadata_json: item.metadata !== undefined
        ? (item.metadata as Prisma.InputJsonValue)
        : Prisma.JsonNull,
      content_hash: item.contentHash,
    }));

    let insertedCount = 0;
    try {
      const created = await prisma.raw_source_item.createMany({
        data: rows,
        skipDuplicates: true,
      });
      insertedCount = created.count;
    } catch (err) {
      console.error(`[worker] COLLECTING: DB insert error for ${result.sourceId}:`, err);
    }

    const skipped = result.items.length - insertedCount;
    perSource.push({
      sourceId: result.sourceId,
      ok: true,
      fetched: result.fetchedCount,
      inserted: insertedCount,
      skipped,
      durationMs: result.durationMs,
    });

    console.log(`[worker] COLLECTING: ${result.sourceId} → fetched=${result.fetchedCount} inserted=${insertedCount} skipped=${skipped}`);
  }

  const okResults = results.filter((r) => r.ok);
  const failedResults = results.filter((r) => !r.ok);
  const totalFetched = results.reduce((sum, r) => sum + r.fetchedCount, 0);
  const totalInserted = perSource.reduce((sum, p) => sum + ((p['inserted'] as number) || 0), 0);
  const totalSkipped = totalFetched - totalInserted;

  return {
    totals: {
      sources: results.length,
      ok: okResults.length,
      failed: failedResults.length,
      fetched: totalFetched,
      inserted: totalInserted,
      skipped: totalSkipped,
    },
    perSource,
  };
}

async function placeholderHandler({ }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  await sleep(600);
  return {
    message: 'placeholder step completed',
    timestamp: new Date().toISOString(),
  };
}

const STEP_HANDLERS: Partial<Record<WorkflowStepName, StepHandler>> = {
  COLLECTING: runCollecting,
};

// ─── Main workflow processor ──────────────────────────────────────────────────

async function processWeeklyBrief(runId: string): Promise<void> {
  await prisma.workflow_run.findUniqueOrThrow({ where: { id: runId } });

  // Mark run as started
  await prisma.workflow_run.update({
    where: { id: runId },
    data: {
      status: 'COLLECTING',
      started_at: new Date(),
    },
  });

  for (const stepDef of WEEKLY_BRIEF_STEPS) {
    const step = await prisma.workflow_step.create({
      data: {
        run_id: runId,
        step_name: stepDef.name,
        status: 'RUNNING',
        started_at: new Date(),
        attempts: 1,
        input_json: { step: stepDef.name, run_id: runId },
      },
    });

    await prisma.workflow_run.update({
      where: { id: runId },
      data: { current_step: stepDef.name },
    });

    const handler = STEP_HANDLERS[stepDef.name as WorkflowStepName] ?? placeholderHandler;
    let output: Record<string, unknown>;

    try {
      output = await handler({ runId, stepId: step.id });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await prisma.workflow_step.update({
        where: { id: step.id },
        data: { status: 'FAILED', finished_at: new Date(), error_message: message },
      });
      throw err; // bubble up to fail the run
    }

    await prisma.workflow_step.update({
      where: { id: step.id },
      data: {
        status: 'SUCCEEDED',
        finished_at: new Date(),
        // Cast through unknown: Prisma's InputJsonValue type is strict but
        // our output is always a plain serialisable object.
        output_json: output as unknown as Parameters<typeof prisma.workflow_step.update>[0]['data']['output_json'],
      },
    });

    const next = nextState(stepDef.name as WorkflowStepName);
    await prisma.workflow_run.update({
      where: { id: runId },
      data: { status: next },
    });
  }

  await prisma.workflow_run.update({
    where: { id: runId },
    data: {
      status: 'READY_FOR_REVIEW',
      finished_at: new Date(),
      current_step: null,
    },
  });

  console.log(`[worker] Run ${runId} completed → READY_FOR_REVIEW`);
}

// ─── BullMQ worker setup ──────────────────────────────────────────────────────

// ioredis ignores a `{ url }` option key, so the URL must be passed as the
// constructor's first argument or it silently defaults to localhost:6379.
// maxRetriesPerRequest:null is required by BullMQ for the worker connection.
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

const worker = new Worker(
  'weekly-brief',
  async (job) => {
    const { runId } = job.data as { runId: string };
    console.log(`[worker] Processing run ${runId}`);

    try {
      await processWeeklyBrief(runId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[worker] Run ${runId} failed:`, message);

      await prisma.workflow_run.update({
        where: { id: runId },
        data: {
          status: 'FAILED',
          finished_at: new Date(),
          error_message: message,
        },
      });

      throw err;
    }
  },
  {
    connection,
    concurrency: 1,
  },
);

worker.on('completed', (job) => {
  console.log(`[worker] Job ${job.id} completed`);
});

worker.on('failed', (job, err) => {
  console.error(`[worker] Job ${job?.id} failed:`, err.message);
});

async function shutdown() {
  console.log('[worker] Shutting down...');
  await worker.close();
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

console.log('[worker] Started, waiting for jobs...');
