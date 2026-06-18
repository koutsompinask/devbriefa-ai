import Fastify from 'fastify';
import cors from '@fastify/cors';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '@devbrief/config';
import { prisma } from '@devbrief/db';

const app = Fastify({ logger: { level: 'info' } });

await app.register(cors, {
  origin: env.NEXT_PUBLIC_API_BASE_URL
    ? [env.NEXT_PUBLIC_API_BASE_URL, 'http://localhost:3000']
    : true,
});

// BullMQ queue. ioredis ignores a `{ url }` option key, so the URL must be
// passed as the constructor's first argument or it silently defaults to
// localhost:6379. maxRetriesPerRequest:null is required by BullMQ.
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const weeklyBriefQueue = new Queue('weekly-brief', { connection });

// ── Routes ────────────────────────────────────────────────────────────────────

app.get('/health', async () => ({ ok: true }));

// GET /api/runs — recent runs with step counts
app.get('/api/runs', async (_req, reply) => {
  const runs = await prisma.workflow_run.findMany({
    orderBy: { created_at: 'desc' },
    take: 50,
    include: {
      _count: { select: { steps: true } },
    },
  });
  return reply.send(runs);
});

// GET /api/runs/:id — run + its steps
app.get<{ Params: { id: string } }>('/api/runs/:id', async (req, reply) => {
  const run = await prisma.workflow_run.findUnique({
    where: { id: req.params.id },
    include: {
      steps: { orderBy: { created_at: 'asc' } },
    },
  });
  if (!run) return reply.status(404).send({ error: 'Run not found' });
  return reply.send(run);
});

// POST /api/runs/weekly-brief — create run, enqueue job
app.post('/api/runs/weekly-brief', async (_req, reply) => {
  const run = await prisma.workflow_run.create({
    data: {
      type: 'weekly-brief',
      status: 'CREATED',
    },
  });

  await weeklyBriefQueue.add('run', { runId: run.id });

  return reply.status(201).send(run);
});

// POST /api/runs/:id/cancel — stub
app.post<{ Params: { id: string } }>('/api/runs/:id/cancel', async (_req, reply) => {
  return reply.status(501).send({ error: 'Not implemented in Phase 1' });
});

// POST /api/runs/:id/retry — stub
app.post<{ Params: { id: string } }>('/api/runs/:id/retry', async (_req, reply) => {
  return reply.status(501).send({ error: 'Not implemented in Phase 1' });
});

// ── Start ─────────────────────────────────────────────────────────────────────

const port = env.API_PORT ?? 3001;

try {
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`api-server listening on port ${port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
