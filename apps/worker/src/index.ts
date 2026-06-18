import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '@devbrief/config';
import { prisma, Prisma } from '@devbrief/db';
import {
  WEEKLY_BRIEF_STEPS,
  buildScoringPrompt,
  buildVerificationPrompt,
  calculateFinalScore,
  nextState,
  storyScoringResponseSchema,
  verificationResponseSchema,
} from '@devbrief/core';
import type { VerificationStatus, WorkflowStepName } from '@devbrief/core';
import { createLlmProvider, runLoggedLlmCall } from '@devbrief/llm';
import { collectAll } from '@devbrief/sources';
import type { SourceDefinition, SourceType } from '@devbrief/sources';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const SCORE_CANDIDATE_LIMIT = 60;
const SELECTED_STORY_COUNT = 5;

// ─── Step handlers ────────────────────────────────────────────────────────────

type StepHandler = (ctx: { runId: string; stepId: string }) => Promise<Record<string, unknown>>;

type RawItemForScoring = Awaited<ReturnType<typeof loadRunNewsItems>>[number]['source_links'][number]['raw_source_item'];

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

async function runDeduplicating({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  const rawItems = await prisma.raw_source_item.findMany({
    where: { collected_in_run_id: runId },
    include: { source: true },
    orderBy: [{ published_at: 'desc' }, { fetched_at: 'desc' }],
  });

  const groups = new Map<string, typeof rawItems>();
  for (const item of rawItems) {
    const key = canonicalStoryKey(item);
    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  }

  let created = 0;
  let reused = 0;
  let linked = 0;

  for (const group of groups.values()) {
    const canonical = pickCanonicalItem(group);
    let newsItem = await prisma.news_item.findFirst({
      where: { canonical_url: canonical.url },
      select: { id: true },
    });

    if (!newsItem) {
      newsItem = await prisma.news_item.create({
        data: {
          canonical_title: canonical.title,
          canonical_url: canonical.url,
          summary: canonical.raw_text?.slice(0, 500) ?? null,
          category: inferFallbackCategory(canonical.title, canonical.raw_text),
        },
        select: { id: true },
      });
      created += 1;
    } else {
      reused += 1;
    }

    const result = await prisma.news_item_source.createMany({
      data: group.map((item) => ({
        news_item_id: newsItem.id,
        raw_source_item_id: item.id,
      })),
      skipDuplicates: true,
    });
    linked += result.count;
  }

  return {
    totals: {
      rawItems: rawItems.length,
      groups: groups.size,
      newsItemsCreated: created,
      newsItemsReused: reused,
      linksCreated: linked,
    },
  };
}

async function runRanking({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  const provider = createLlmProvider();
  const newsItems = await loadRunNewsItems(runId);
  const candidates = rankPreselectedCandidates(newsItems).slice(0, SCORE_CANDIDATE_LIMIT);

  const scored: Array<{ id: string; title: string; finalScore: number }> = [];

  for (const item of candidates) {
    const primaryRaw = pickPrimaryRawItem(item.source_links.map((link) => link.raw_source_item));
    const prompt = buildScoringPrompt({
      title: item.canonical_title,
      url: item.canonical_url,
      sourceName: primaryRaw?.source?.name,
      publishedAt: primaryRaw?.published_at,
      rawText: primaryRaw?.raw_text,
      metadata: primaryRaw?.metadata_json as Record<string, unknown> | null,
    });
    const fallback = buildFallbackScore(item);

    const result = await runLoggedLlmCall({
      client: prisma,
      provider: provider.provider,
      model: provider.models.reasoning,
      purpose: 'story_scoring',
      request: { storyId: item.id, title: item.canonical_title },
      execute: () =>
        provider.generateJson({
          system: prompt.system,
          prompt: prompt.user,
          schema: storyScoringResponseSchema,
          fallback,
          temperature: 0.2,
          maxOutputTokens: 900,
        }),
    });

    const finalScore = calculateFinalScore(result.data);
    await prisma.news_item.update({
      where: { id: item.id },
      data: {
        category: result.data.category,
        summary: result.data.summary,
        scoring_reasoning: result.data.scoring_reasoning,
        source_trust_score: result.data.source_trust_score,
        importance_score: result.data.importance_score,
        developer_relevance_score: result.data.developer_relevance_score,
        public_interest_score: result.data.public_interest_score,
        novelty_score: result.data.novelty_score,
        confidence_score: result.data.confidence_score,
        content_potential_score: result.data.content_potential_score,
        final_score: finalScore,
      },
    });
    scored.push({ id: item.id, title: item.canonical_title, finalScore });
  }

  scored.sort((left, right) => right.finalScore - left.finalScore);

  return {
    totals: {
      candidates: newsItems.length,
      scored: scored.length,
      selected: Math.min(SELECTED_STORY_COUNT, scored.length),
      provider: provider.provider,
    },
    topStories: scored.slice(0, SELECTED_STORY_COUNT),
  };
}

async function runVerifying({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  const provider = createLlmProvider();
  const newsItems = await loadRunNewsItems(runId);
  const topStories = newsItems
    .filter((item) => item.final_score !== null)
    .sort((left, right) => (right.final_score ?? 0) - (left.final_score ?? 0))
    .slice(0, SELECTED_STORY_COUNT);

  const byStatus: Record<string, number> = {};
  const verified: Array<{ id: string; title: string; status: string }> = [];

  for (const item of topStories) {
    const rawItems = item.source_links.map((link) => link.raw_source_item);
    const primaryRaw = pickPrimaryRawItem(rawItems);
    const sourceLabels = Array.from(new Set(rawItems.map((raw) => raw.source?.name).filter(Boolean)));
    const prompt = buildVerificationPrompt({
      title: item.canonical_title,
      url: item.canonical_url,
      category: item.category,
      summary: item.summary,
      sourceName: primaryRaw?.source?.name,
      publishedAt: primaryRaw?.published_at,
      evidence: rawItems.map((raw) => `${raw.source?.name ?? 'Unknown source'}: ${raw.title}`),
      sourceLabels,
      finalScore: item.final_score,
    });

    const result = await runLoggedLlmCall({
      client: prisma,
      provider: provider.provider,
      model: provider.models.reasoning,
      purpose: 'story_verification',
      request: { storyId: item.id, title: item.canonical_title },
      execute: () =>
        provider.generateJson({
          system: prompt.system,
          prompt: prompt.user,
          schema: verificationResponseSchema,
          fallback: buildFallbackVerification(rawItems),
          temperature: 0,
          maxOutputTokens: 500,
        }),
    });

    await prisma.news_item.update({
      where: { id: item.id },
      data: { verification_status: result.data.verification_status },
    });

    byStatus[result.data.verification_status] = (byStatus[result.data.verification_status] ?? 0) + 1;
    verified.push({ id: item.id, title: item.canonical_title, status: result.data.verification_status });
  }

  return {
    totals: {
      selected: topStories.length,
      provider: provider.provider,
      byStatus,
    },
    topStories: verified,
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
  DEDUPLICATING: runDeduplicating,
  RANKING: runRanking,
  VERIFYING: runVerifying,
};

async function loadRunNewsItems(runId: string) {
  return prisma.news_item.findMany({
    where: {
      source_links: {
        some: {
          raw_source_item: {
            collected_in_run_id: runId,
          },
        },
      },
    },
    include: {
      source_links: {
        include: {
          raw_source_item: {
            include: { source: true },
          },
        },
      },
    },
  });
}

function canonicalStoryKey(item: { url: string; title: string }): string {
  try {
    const url = new URL(item.url);
    url.hash = '';
    for (const param of Array.from(url.searchParams.keys())) {
      if (param.startsWith('utm_') || ['fbclid', 'gclid', 'mc_cid', 'mc_eid'].includes(param)) {
        url.searchParams.delete(param);
      }
    }
    return `url:${url.toString().replace(/\/$/, '').toLowerCase()}`;
  } catch {
    return `title:${item.title.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  }
}

function pickCanonicalItem<T extends { published_at: Date | null; fetched_at: Date; title: string }>(items: T[]): T {
  return [...items].sort((left, right) => {
    const leftTime = left.published_at?.getTime() ?? left.fetched_at.getTime();
    const rightTime = right.published_at?.getTime() ?? right.fetched_at.getTime();
    return rightTime - leftTime || left.title.length - right.title.length;
  })[0]!;
}

function pickPrimaryRawItem(items: RawItemForScoring[]): RawItemForScoring | undefined {
  return [...items].sort((left, right) => {
    const trustDelta = trustScore(right.source?.trust_level) - trustScore(left.source?.trust_level);
    if (trustDelta !== 0) return trustDelta;
    return (right.published_at?.getTime() ?? right.fetched_at.getTime()) - (left.published_at?.getTime() ?? left.fetched_at.getTime());
  })[0];
}

function rankPreselectedCandidates<T extends Awaited<ReturnType<typeof loadRunNewsItems>>[number]>(items: T[]): T[] {
  return [...items].sort((left, right) => preScore(right) - preScore(left));
}

function preScore(item: Awaited<ReturnType<typeof loadRunNewsItems>>[number]): number {
  const rawItems = item.source_links.map((link) => link.raw_source_item);
  const maxTrust = Math.max(...rawItems.map((raw) => trustScore(raw.source?.trust_level)), 35);
  const sourceDiversity = new Set(rawItems.map((raw) => raw.source_id)).size;
  const recency = Math.max(...rawItems.map((raw) => raw.published_at?.getTime() ?? raw.fetched_at.getTime()));
  const ageDays = Math.max(0, (Date.now() - recency) / 86_400_000);
  return maxTrust + sourceDiversity * 8 + Math.max(0, 14 - ageDays);
}

function buildFallbackScore(item: Awaited<ReturnType<typeof loadRunNewsItems>>[number]) {
  const rawItems = item.source_links.map((link) => link.raw_source_item);
  const primary = pickPrimaryRawItem(rawItems);
  const sourceTrust = Math.max(...rawItems.map((raw) => trustScore(raw.source?.trust_level)), 45);
  const title = item.canonical_title.toLowerCase();
  const rawText = primary?.raw_text?.toLowerCase() ?? '';
  const text = `${title} ${rawText}`;
  const developerBoost = matchesAny(text, ['api', 'sdk', 'developer', 'github', 'open source', 'typescript', 'python', 'security', 'database']) ? 18 : 0;
  const aiBoost = matchesAny(text, ['ai', 'llm', 'model', 'agent', 'gemini', 'openai', 'anthropic']) ? 12 : 0;
  const sourceDiversity = new Set(rawItems.map((raw) => raw.source_id)).size;
  const confidence = Math.min(95, sourceTrust + sourceDiversity * 10);

  return {
    category: inferFallbackCategory(item.canonical_title, primary?.raw_text),
    summary: (primary?.raw_text ?? item.summary ?? item.canonical_title).slice(0, 280),
    scoring_reasoning: `Fallback score based on source trust, recency, developer relevance keywords, and ${sourceDiversity} source(s).`,
    source_trust_score: sourceTrust,
    importance_score: Math.min(92, 48 + aiBoost + developerBoost / 2 + sourceDiversity * 5),
    developer_relevance_score: Math.min(96, 55 + developerBoost + aiBoost / 2),
    public_interest_score: Math.min(90, 45 + aiBoost + sourceDiversity * 4),
    novelty_score: Math.min(86, 50 + (matchesAny(text, ['launch', 'release', 'new', 'announces', 'introduces']) ? 18 : 0)),
    confidence_score: confidence,
    content_potential_score: Math.min(92, 52 + developerBoost / 2 + aiBoost + (item.canonical_title.length < 95 ? 10 : 0)),
  };
}

function buildFallbackVerification(rawItems: RawItemForScoring[]) {
  const sourceCount = new Set(rawItems.map((raw) => raw.source_id)).size;
  const hasHighTrust = rawItems.some((raw) => raw.source?.trust_level === 'high');
  const titleText = rawItems.map((raw) => raw.title).join(' ').toLowerCase();
  const verification_status: VerificationStatus =
    matchesAny(titleText, ['rumor', 'reportedly', 'leak'])
      ? 'RUMOR'
      : matchesAny(titleText, ['paper', 'arxiv', 'preprint'])
      ? 'RESEARCH_PREPRINT'
      : hasHighTrust
      ? 'OFFICIAL_CONFIRMED'
      : sourceCount > 1
      ? 'MULTI_SOURCE_CONFIRMED'
      : 'COMMUNITY_SIGNAL_ONLY';

  return {
    verification_status,
    reasoning: `Fallback verification based on ${sourceCount} source(s) and source trust labels.`,
    manual_approval_required: verification_status === 'RUMOR',
  };
}

function inferFallbackCategory(title: string, rawText?: string | null): string {
  const text = `${title} ${rawText ?? ''}`.toLowerCase();
  if (matchesAny(text, ['security', 'cve', 'vulnerability'])) return 'security';
  if (matchesAny(text, ['github', 'open source', 'repository'])) return 'open source';
  if (matchesAny(text, ['paper', 'arxiv', 'research'])) return 'research';
  if (matchesAny(text, ['api', 'sdk', 'developer', 'tool'])) return 'developer tools';
  if (matchesAny(text, ['model', 'llm', 'ai', 'agent'])) return 'model release';
  if (matchesAny(text, ['cloud', 'database', 'infrastructure'])) return 'infrastructure';
  return 'platform update';
}

function matchesAny(value: string, needles: string[]): boolean {
  return needles.some((needle) => value.includes(needle));
}

function trustScore(trustLevel: string | null | undefined): number {
  if (trustLevel === 'high') return 88;
  if (trustLevel === 'medium') return 68;
  if (trustLevel === 'low') return 45;
  return 50;
}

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

let shuttingDown = false;

async function shutdown() {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  console.log('[worker] Shutting down...');
  try {
    await worker.close();
    if (connection.status !== 'end') {
      await connection.quit();
    }
    await prisma.$disconnect();
    process.exit(0);
  } catch (err) {
    console.error('[worker] Shutdown error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

console.log('[worker] Started, waiting for jobs...');
