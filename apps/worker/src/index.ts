import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '@devbrief/config';
import { prisma } from '@devbrief/db';
import { WEEKLY_BRIEF_STEPS, nextState } from '@devbrief/core';
import type { WorkflowStepName } from '@devbrief/core';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function processWeeklyBrief(runId: string): Promise<void> {
  // Load the run
  const run = await prisma.workflow_run.findUniqueOrThrow({ where: { id: runId } });

  // Mark run as started (COLLECTING is first step)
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

    // Update run's current_step
    await prisma.workflow_run.update({
      where: { id: runId },
      data: { current_step: stepDef.name },
    });

    // Placeholder work — sleep ~600ms
    await sleep(600);

    const output = {
      step: stepDef.name,
      message: `${stepDef.displayName} completed (placeholder)`,
      timestamp: new Date().toISOString(),
      items_processed: Math.floor(Math.random() * 50) + 1,
    };

    // Mark step SUCCEEDED
    await prisma.workflow_step.update({
      where: { id: step.id },
      data: {
        status: 'SUCCEEDED',
        finished_at: new Date(),
        output_json: output,
      },
    });

    // Advance run state
    const next = nextState(stepDef.name as WorkflowStepName);
    await prisma.workflow_run.update({
      where: { id: runId },
      data: { status: next },
    });
  }

  // Final: mark run READY_FOR_REVIEW and set finished_at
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

// Graceful shutdown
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
