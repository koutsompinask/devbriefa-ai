import Fastify from 'fastify';
import cors from '@fastify/cors';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, isAbsolute, resolve, relative } from 'node:path';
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

function parseDbId(value: string): bigint | null {
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function serializeDbIds<T>(value: T): T {
  if (typeof value === 'bigint') {
    return value.toString() as unknown as T;
  }
  if (value instanceof Date) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeDbIds(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      output[key] = serializeDbIds(nested);
    }
    return output as T;
  }
  return value;
}

function findWorkspaceRoot(startDir: string): string {
  let current = startDir;
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = resolve(current, '..');
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

function isPathInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function resolveServableAssetPath(localPath: string): string | null {
  const workspaceRoot = findWorkspaceRoot(process.cwd());
  const resolvedPath = localPath.startsWith('/') ? resolve(localPath) : resolve(workspaceRoot, localPath);
  const generatedRoot = resolve(workspaceRoot, 'generated-assets');

  return isPathInside(generatedRoot, resolvedPath) ? resolvedPath : null;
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

  return reply.send(serializeDbIds({
    data: runs,
    pagination: paginationMeta(total, page, pageSize),
  }));
});

// GET /api/runs/:id — run + its steps
app.get<{ Params: { id: string } }>('/api/runs/:id', async (req, reply) => {
  const id = parseDbId(req.params.id);
  if (id === null) return reply.status(400).send({ error: 'Invalid run id' });
  const run = await prisma.workflow_run.findUnique({
    where: { id },
    include: {
      steps: { orderBy: { created_at: 'asc' } },
    },
  });
  if (!run) return reply.status(404).send({ error: 'Run not found' });
  return reply.send(serializeDbIds(run));
});

// POST /api/runs/weekly-brief — create run, enqueue job
app.post('/api/runs/weekly-brief', async (_req, reply) => {
  const run = await prisma.workflow_run.create({
    data: {
      type: 'weekly-brief',
      status: 'CREATED',
    },
  });

  await weeklyBriefQueue.add('run', { runId: run.id.toString() });

  return reply.status(201).send(serializeDbIds(run));
});

// GET /api/runs/:id/items — paginated collected items for a run
app.get<{ Params: { id: string }; Querystring: PaginationQuery }>(
  '/api/runs/:id/items',
  async (req, reply) => {
    const id = parseDbId(req.params.id);
    if (id === null) return reply.status(400).send({ error: 'Invalid run id' });
    const { page, pageSize, skip } = getPagination(req.query, 25, 100);
    const where = { collected_in_run_id: id };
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

    return reply.send(serializeDbIds({
      data: items,
      pagination: paginationMeta(total, page, pageSize),
    }));
  },
);

// GET /api/runs/:id/news-items — ranked/scored news items sourced from this run
app.get<{ Params: { id: string } }>('/api/runs/:id/news-items', async (req, reply) => {
  const id = parseDbId(req.params.id);
  if (id === null) return reply.status(400).send({ error: 'Invalid run id' });
  let rows = await prisma.news_item.findMany({
    where: {
      source_links: {
        some: {
          raw_source_item: {
            collected_in_run_id: id,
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

  if (rows.length === 0) {
    const brief = await prisma.weekly_brief.findUnique({
      where: { run_id: id },
      include: {
        brief_stories: {
          orderBy: { position: 'asc' },
          include: {
            news_item: {
              include: {
                source_links: {
                  include: {
                    raw_source_item: {
                      include: { source: { select: { id: true, name: true, trust_level: true } } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    rows = brief?.brief_stories.map((story) => story.news_item) ?? [];
  }

  return reply.send(serializeDbIds(rows));
});

// GET /api/runs/:id/brief — generated draft brief for a run
app.get<{ Params: { id: string } }>('/api/runs/:id/brief', async (req, reply) => {
  const id = parseDbId(req.params.id);
  if (id === null) return reply.status(400).send({ error: 'Invalid run id' });
  const brief = await prisma.weekly_brief.findFirst({
    where: {
      OR: [
        { run_id: id },
        {
          brief_stories: {
            some: {
              news_item: {
                source_links: {
                  some: {
                    raw_source_item: {
                      collected_in_run_id: id,
                    },
                  },
                },
              },
            },
          },
        },
      ],
    },
    include: {
      brief_stories: {
        orderBy: { position: 'asc' },
        include: {
          news_item: {
            include: {
              source_links: {
                include: {
                  raw_source_item: {
                    include: { source: { select: { id: true, name: true, trust_level: true } } },
                  },
                },
              },
            },
          },
        },
      },
      content_assets: { orderBy: { created_at: 'asc' } },
    },
    orderBy: { updated_at: 'desc' },
  });

  if (!brief) return reply.status(404).send({ error: 'Brief not found for run' });
  return reply.send(serializeDbIds(brief));
});

// GET /api/briefs — paginated generated briefs
app.get<{ Querystring: PaginationQuery }>('/api/briefs', async (req, reply) => {
  const { page, pageSize, skip } = getPagination(req.query, 20, 100);
  const [total, briefs] = await prisma.$transaction([
    prisma.weekly_brief.count(),
    prisma.weekly_brief.findMany({
      orderBy: { created_at: 'desc' },
      skip,
      take: pageSize,
      include: {
        _count: { select: { brief_stories: true, content_assets: true } },
      },
    }),
  ]);

  return reply.send(serializeDbIds({
    data: briefs,
    pagination: paginationMeta(total, page, pageSize),
  }));
});

// GET /api/briefs/:id — generated brief detail
app.get<{ Params: { id: string } }>('/api/briefs/:id', async (req, reply) => {
  const id = parseDbId(req.params.id);
  if (id === null) return reply.status(400).send({ error: 'Invalid brief id' });
  const brief = await prisma.weekly_brief.findUnique({
    where: { id },
    include: {
      brief_stories: {
        orderBy: { position: 'asc' },
        include: { news_item: true },
      },
      content_assets: { orderBy: { created_at: 'asc' } },
      publishing_records: { orderBy: { created_at: 'desc' } },
    },
  });

  if (!brief) return reply.status(404).send({ error: 'Brief not found' });
  return reply.send(serializeDbIds(brief));
});

// GET /api/content-assets/:id/file — local rendered asset preview
app.get<{ Params: { id: string } }>('/api/content-assets/:id/file', async (req, reply) => {
  const id = parseDbId(req.params.id);
  if (id === null) return reply.status(400).send({ error: 'Invalid asset id' });
  const asset = await prisma.content_asset.findUnique({
    where: { id },
    select: { id: true, type: true, local_path: true },
  });

  if (!asset?.local_path) {
    return reply.status(404).send({ error: 'Asset file not found' });
  }

  if (asset.type !== 'instagram_slide_png') {
    return reply.status(400).send({ error: 'Asset is not a rendered carousel image' });
  }

  const filePath = resolveServableAssetPath(asset.local_path);
  if (!filePath) {
    return reply.status(403).send({ error: 'Asset path is not servable' });
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      return reply.status(404).send({ error: 'Asset file not found' });
    }
  } catch {
    return reply.status(404).send({ error: 'Asset file not found' });
  }

  reply
    .header('content-type', 'image/png')
    .header('content-disposition', `inline; filename="${basename(filePath)}"`);
  return reply.send(createReadStream(filePath));
});

// GET /api/sources — list all sources
app.get('/api/sources', async (_req, reply) => {
  const sources = await prisma.source.findMany({ orderBy: { name: 'asc' } });
  return reply.send(serializeDbIds(sources));
});

// GET /api/items — recent items across all runs
app.get<{ Querystring: { limit?: string } }>('/api/items', async (req, reply) => {
  const limit = Math.min(Number(req.query.limit ?? 100), 500);
  const items = await prisma.raw_source_item.findMany({
    include: { source: { select: { id: true, name: true } } },
    orderBy: { fetched_at: 'desc' },
    take: limit,
  });
  return reply.send(serializeDbIds(items));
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
