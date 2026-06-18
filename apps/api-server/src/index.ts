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

interface PaginationQuery {
  page?: string;
  pageSize?: string;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function getPagination(query: PaginationQuery, defaultPageSize: number, maxPageSize: number) {
  const page = parsePositiveInt(query.page, 1);
  const requestedPageSize = parsePositiveInt(query.pageSize, defaultPageSize);
  const pageSize = Math.min(requestedPageSize, maxPageSize);

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
  };
}

function paginationMeta(total: number, page: number, pageSize: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

// ── Routes ────────────────────────────────────────────────────────────────────

app.get('/health', async () => ({ ok: true }));

// GET /api/runs — paginated runs with step counts
app.get<{ Querystring: PaginationQuery }>('/api/runs', async (req, reply) => {
  const { page, pageSize, skip } = getPagination(req.query, 20, 100);
  const [total, runs] = await prisma.$transaction([
    prisma.workflow_run.count(),
    prisma.workflow_run.findMany({
      orderBy: { created_at: 'desc' },
      skip,
      take: pageSize,
      include: {
        _count: { select: { steps: true } },
      },
    }),
  ]);

  return reply.send({
    data: runs,
    pagination: paginationMeta(total, page, pageSize),
  });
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

// GET /api/runs/:id/items — paginated collected items for a run
app.get<{ Params: { id: string }; Querystring: PaginationQuery }>(
  '/api/runs/:id/items',
  async (req, reply) => {
    const { page, pageSize, skip } = getPagination(req.query, 25, 100);
    const where = { collected_in_run_id: req.params.id };
    const [total, items] = await prisma.$transaction([
      prisma.raw_source_item.count({ where }),
      prisma.raw_source_item.findMany({
        where,
        include: { source: { select: { id: true, name: true } } },
        orderBy: [{ published_at: 'desc' }, { fetched_at: 'desc' }],
        skip,
        take: pageSize,
      }),
    ]);

    return reply.send({
      data: items,
      pagination: paginationMeta(total, page, pageSize),
    });
  },
);

// GET /api/runs/:id/news-items — ranked/scored news items sourced from this run
app.get<{ Params: { id: string } }>('/api/runs/:id/news-items', async (req, reply) => {
  const rows = await prisma.news_item.findMany({
    where: {
      source_links: {
        some: {
          raw_source_item: {
            collected_in_run_id: req.params.id,
          },
        },
      },
    },
    include: {
      source_links: {
        include: {
          raw_source_item: {
            include: { source: { select: { id: true, name: true, trust_level: true } } },
          },
        },
      },
    },
    orderBy: [{ final_score: 'desc' }, { created_at: 'desc' }],
  });

  return reply.send(rows);
});

// GET /api/sources — list all sources
app.get('/api/sources', async (_req, reply) => {
  const sources = await prisma.source.findMany({ orderBy: { name: 'asc' } });
  return reply.send(sources);
});

// GET /api/items — recent items across all runs
app.get<{ Querystring: { limit?: string } }>('/api/items', async (req, reply) => {
  const limit = Math.min(Number(req.query.limit ?? 100), 500);
  const items = await prisma.raw_source_item.findMany({
    include: { source: { select: { id: true, name: true } } },
    orderBy: { fetched_at: 'desc' },
    take: limit,
  });
  return reply.send(items);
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
