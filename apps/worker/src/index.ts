import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { env } from '@devbrief/config';
import { prisma, Prisma } from '@devbrief/db';
import {
  WEEKLY_BRIEF_STEPS,
  buildContentQualityReviewPrompt,
  buildScoringPrompt,
  buildWeeklyBriefWritingPrompt,
  buildVerificationPrompt,
  calculateFinalScore,
  contentQualityReviewSchema,
  nextState,
  storyScoringResponseSchema,
  weeklyBriefDraftSchema,
  verificationResponseSchema,
} from '@devbrief/core';
import type {
  ContentStoryContext,
  VerificationStatus,
  WeeklyBriefDraft,
  WorkflowStepName,
} from '@devbrief/core';
import { createLlmProvider, runLoggedLlmCall } from '@devbrief/llm';
import { coerceCarouselSlides, renderCarouselSlidesToPng } from '@devbrief/rendering';
import type { CarouselSlideInput } from '@devbrief/rendering';
import { collectAll } from '@devbrief/sources';
import type { SourceDefinition, SourceType } from '@devbrief/sources';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const SCORE_CANDIDATE_LIMIT = 60;
const SELECTED_STORY_COUNT = 5;
const ASTRO_CONTENT_DIR = env.ASTRO_CONTENT_DIR ?? 'apps/astro-site/src/content/briefs';
const GENERATED_ASSET_DIR = 'generated-assets';

function toDbId(value: string | bigint): bigint {
  return typeof value === 'bigint' ? value : BigInt(value);
}

// ─── Step handlers ────────────────────────────────────────────────────────────

type StepHandler = (ctx: { runId: string; stepId: string }) => Promise<Record<string, unknown>>;

type RawItemForScoring = Awaited<ReturnType<typeof loadRunNewsItems>>[number]['source_links'][number]['raw_source_item'];

async function runCollecting({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  // 1. Load enabled sources from DB
  const dbSources = await prisma.source.findMany({ where: { enabled: true } });
  const sourceIdBySlug = new Map(dbSources.map((row) => [row.slug, row.id] as const));
  const dbRunId = toDbId(runId);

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
    id: row.slug,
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

    const dbSourceId = sourceIdBySlug.get(result.sourceId);
    if (dbSourceId === undefined) {
      perSource.push({
        sourceId: result.sourceId,
        ok: false,
        fetched: result.fetchedCount,
        inserted: 0,
        skipped: result.items.length,
        error: 'source slug was not found in the DB source table',
        durationMs: result.durationMs,
      });
      continue;
    }

    // Build row objects. metadata_json must use Prisma.JsonNull (not JS null) for a
    // nullable JSON field; Prisma's InputJsonValue type won't accept plain null.
    const rows = result.items.map((item) => ({
      source_id: dbSourceId,
      collected_in_run_id: dbRunId,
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
  const dbRunId = toDbId(runId);
  const rawItems = await prisma.raw_source_item.findMany({
    where: { collected_in_run_id: dbRunId },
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
      request: { storyId: item.id.toString(), title: item.canonical_title },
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
    scored.push({ id: item.id.toString(), title: item.canonical_title, finalScore });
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
      request: { storyId: item.id.toString(), title: item.canonical_title },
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
    verified.push({ id: item.id.toString(), title: item.canonical_title, status: result.data.verification_status });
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

async function runWriting({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  const provider = createLlmProvider();
  const topStories = await loadSelectedStories(runId);

  if (topStories.length === 0) {
    throw new Error('WRITING requires at least one verified/scored story');
  }

  const week = getCurrentUtcWeekWindow();
  const storyContexts = buildContentStoryContexts(topStories);
  const prompt = buildWeeklyBriefWritingPrompt({
    issueDate: week.weekStart,
    titleHint: `${Math.min(SELECTED_STORY_COUNT, topStories.length)} AI & Software Updates Engineers Should Know This Week`,
    audience: 'software engineers who want a practical weekly update',
    stories: storyContexts,
  });
  const fallback = buildFallbackDraft(storyContexts, week.weekStart);

  const result = await runLoggedLlmCall({
    client: prisma,
    provider: provider.provider,
    model: provider.models.reasoning,
    purpose: 'weekly_brief_writing',
    request: { runId, storyIds: storyContexts.map((story) => story.newsItemId) },
    execute: () =>
      provider.generateJson({
        system: prompt.system,
        prompt: prompt.user,
        schema: weeklyBriefDraftSchema,
        fallback,
        temperature: 0.4,
        maxOutputTokens: 4_000,
      }),
  });

  const draft = {
    ...result.data,
    slug: ensureRunScopedSlug(result.data.slug, runId),
  };
  const markdownPath = await writeAstroMarkdownDraft(draft, week.weekStart);

  const brief = await prisma.weekly_brief.upsert({
    where: { run_id: toDbId(runId) },
    create: {
      run_id: toDbId(runId),
      week_start: week.weekStart,
      week_end: week.weekEnd,
      title: draft.title,
      slug: draft.slug,
      status: 'DRAFT_GENERATED',
      summary: draft.summary,
      instagram_caption: draft.instagram_caption,
      astro_markdown_path: markdownPath,
    },
    update: {
      week_start: week.weekStart,
      week_end: week.weekEnd,
      title: draft.title,
      status: 'DRAFT_GENERATED',
      summary: draft.summary,
      instagram_caption: draft.instagram_caption,
      astro_markdown_path: markdownPath,
    },
  });

  await prisma.$transaction([
    prisma.brief_story.deleteMany({ where: { brief_id: brief.id } }),
    prisma.content_asset.deleteMany({
      where: {
        brief_id: brief.id,
        type: { in: ['instagram_slides', 'instagram_alt_text', 'astro_markdown', 'quality_review'] },
      },
    }),
  ]);

  await prisma.brief_story.createMany({
    data: draft.stories.map((story) => ({
      brief_id: brief.id,
      news_item_id: toDbId(story.news_item_id),
      position: story.position,
      story_angle: story.story_angle,
      why_it_matters: story.why_it_matters,
      practical_takeaway: story.practical_takeaway,
    })),
  });

  await prisma.content_asset.createMany({
    data: [
      {
        brief_id: brief.id,
        type: 'instagram_slides',
        platform: 'instagram',
        metadata_json: {
          slides: draft.instagram_slides,
          sources: draft.sources,
        } as Prisma.InputJsonValue,
        status: 'DRAFT_GENERATED',
      },
      {
        brief_id: brief.id,
        type: 'instagram_alt_text',
        platform: 'instagram',
        metadata_json: { altText: draft.instagram_alt_text } as Prisma.InputJsonValue,
        status: 'DRAFT_GENERATED',
      },
      {
        brief_id: brief.id,
        type: 'astro_markdown',
        platform: 'astro',
        local_path: markdownPath,
        metadata_json: {
          intro: draft.intro,
          markdown: draft.astro_markdown,
        } as Prisma.InputJsonValue,
        status: 'DRAFT_GENERATED',
      },
    ],
  });

  return {
    briefId: brief.id.toString(),
    slug: draft.slug,
    storyCount: draft.stories.length,
    slideCount: draft.instagram_slides.length,
    markdownPath,
    provider: provider.provider,
  };
}

async function runReviewing({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  const provider = createLlmProvider();
  const brief = await loadRunBrief(runId);

  if (!brief) {
    throw new Error('REVIEWING requires a generated weekly brief');
  }

  const draft = buildDraftFromBrief(brief);
  const storyContexts = buildContentStoryContexts(await loadSelectedStories(runId));
  const prompt = buildContentQualityReviewPrompt({ draft, stories: storyContexts });
  const fallback = buildFallbackQualityReview(draft);

  const result = await runLoggedLlmCall({
    client: prisma,
    provider: provider.provider,
    model: provider.models.reasoning,
    purpose: 'weekly_brief_quality_review',
    request: { runId, briefId: brief.id.toString() },
    execute: () =>
      provider.generateJson({
        system: prompt.system,
        prompt: prompt.user,
        schema: contentQualityReviewSchema,
        fallback,
        temperature: 0,
        maxOutputTokens: 1_200,
      }),
  });

  await prisma.content_asset.deleteMany({
    where: { brief_id: brief.id, type: 'quality_review' },
  });
  await prisma.content_asset.create({
    data: {
      brief_id: brief.id,
      type: 'quality_review',
      platform: 'internal',
      metadata_json: result.data as Prisma.InputJsonValue,
      status: result.data.passed ? 'FACT_CHECKED' : 'DRAFT_GENERATED',
    },
  });
  await prisma.weekly_brief.update({
    where: { id: brief.id },
    data: {
      status: result.data.passed ? 'FACT_CHECKED' : 'DRAFT_GENERATED',
      summary: result.data.revised_summary ?? brief.summary,
    },
  });

  return {
    briefId: brief.id.toString(),
    passed: result.data.passed,
    issueCount: result.data.issues.length,
    provider: provider.provider,
  };
}

async function runRendering({ runId }: { runId: string; stepId: string }): Promise<Record<string, unknown>> {
  const brief = await loadRunBrief(runId);

  if (!brief) {
    throw new Error('RENDERING requires a generated weekly brief');
  }

  const slideAsset = brief.content_assets.find((asset) => asset.type === 'instagram_slides');
  const slides = readCarouselSlidesFromAsset(slideAsset?.metadata_json);

  if (slides.length === 0) {
    throw new Error('RENDERING requires instagram slide copy');
  }

  const outputDir = resolveGeneratedAssetPath(
    'briefs',
    sanitizePathSegment(brief.slug ?? brief.id.toString()),
    'carousel',
  );
  const renderResult = await renderCarouselSlidesToPng(slides, {
    outputDir,
    fileNamePrefix: sanitizePathSegment(brief.slug ?? brief.id.toString()),
  });

  await prisma.$transaction([
    prisma.content_asset.deleteMany({
      where: { brief_id: brief.id, type: 'instagram_slide_png' },
    }),
    prisma.content_asset.updateMany({
      where: { brief_id: brief.id, type: { in: ['instagram_slides', 'instagram_alt_text'] } },
      data: { status: 'ASSETS_RENDERED' },
    }),
    prisma.weekly_brief.update({
      where: { id: brief.id },
      data: { status: 'ASSETS_RENDERED' },
    }),
    prisma.content_asset.createMany({
      data: renderResult.slides.map((slide) => {
        const sourceSlide = slides[slide.index];
        return {
          brief_id: brief.id,
          type: 'instagram_slide_png',
          platform: 'instagram',
          local_path: slide.localPath,
          metadata_json: {
            position: slide.position,
            index: slide.index,
            fileName: slide.fileName,
            byteSize: slide.byteSize,
            news_item_id: sourceSlide?.news_item_id,
            title: sourceSlide?.title,
          } as Prisma.InputJsonValue,
          status: 'ASSETS_RENDERED',
        };
      }),
    }),
  ]);

  return {
    briefId: brief.id.toString(),
    renderedCount: renderResult.slides.length,
    outputDir: renderResult.outputDir,
    files: renderResult.slides.map((slide) => ({
      position: slide.position,
      localPath: slide.localPath,
      byteSize: slide.byteSize,
    })),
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
  WRITING: runWriting,
  REVIEWING: runReviewing,
  RENDERING: runRendering,
};

async function loadRunNewsItems(runId: string) {
  const dbRunId = toDbId(runId);
  const runItems = await prisma.news_item.findMany({
    where: {
      source_links: {
        some: {
          raw_source_item: {
            collected_in_run_id: dbRunId,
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

  if (runItems.length > 0) {
    return runItems;
  }

  const since = new Date(Date.now() - 7 * 86_400_000);
  return prisma.news_item.findMany({
    where: {
      source_links: {
        some: {
          raw_source_item: {
            OR: [
              { published_at: { gte: since } },
              { fetched_at: { gte: since } },
            ],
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

async function loadSelectedStories(runId: string) {
  const newsItems = await loadRunNewsItems(runId);
  return newsItems
    .filter((item) => item.final_score !== null)
    .sort((left, right) => (right.final_score ?? 0) - (left.final_score ?? 0))
    .slice(0, SELECTED_STORY_COUNT);
}

function buildContentStoryContexts(items: Awaited<ReturnType<typeof loadRunNewsItems>>): ContentStoryContext[] {
  return items.map((item) => {
    const rawItems = item.source_links.map((link) => link.raw_source_item);
    const primary = pickPrimaryRawItem(rawItems);
    return {
      newsItemId: item.id.toString(),
      title: item.canonical_title,
      url: item.canonical_url,
      sourceName: primary?.source?.name,
      publishedAt: primary?.published_at,
      summary: item.summary,
      scoringSummary: item.scoring_reasoning,
      finalScore: item.final_score,
      verificationStatus: item.verification_status,
      sources: rawItems.map((raw) => ({
        label: raw.title,
        url: raw.url,
        publisher: raw.source?.name,
      })),
    };
  });
}

function buildFallbackDraft(stories: ContentStoryContext[], weekStart: Date): WeeklyBriefDraft {
  const issueDate = weekStart.toISOString().slice(0, 10);
  const title = `${Math.min(SELECTED_STORY_COUNT, stories.length)} AI & Software Updates Engineers Should Know This Week`;
  const slug = `${issueDate}-weekly-devbrief`;
  const newsSlides = stories.slice(0, SELECTED_STORY_COUNT).map((story, index) => ({
    position: index + 2,
    title: story.title.slice(0, 120),
    body: `${story.summary ?? story.title} Why engineers care: ${verificationFrame(story.verificationStatus)}.`.slice(0, 500),
    source_label: story.sourceName ?? story.sources?.[0]?.publisher ?? 'Source',
    news_item_id: story.newsItemId,
  }));
  const slides = [
    {
      position: 1,
      title,
      body: 'A practical weekly scan of AI, software, open-source, and developer-tooling updates.',
    },
    ...newsSlides,
  ].slice(0, 8);
  const briefStories = stories.slice(0, SELECTED_STORY_COUNT).map((story, index) => ({
    news_item_id: story.newsItemId,
    position: index + 1,
    story_angle: (story.summary ?? story.title).slice(0, 240),
    why_it_matters: `This matters to engineers because it may affect tools, workflows, architecture choices, or product decisions. ${verificationFrame(story.verificationStatus)}.`,
    practical_takeaway: 'Skim the source, note the developer impact, and decide whether it changes your stack or roadmap this week.',
    sources: normalizeBriefSources(story),
  }));
  const sources = dedupeSources(briefStories.flatMap((story) => story.sources));

  return {
    title,
    slug,
    summary: `A weekly engineer-focused brief covering ${stories.length} selected AI and software updates.`,
    intro: 'Here are the software and AI updates worth a practical look this week.',
    instagram_slides: slides,
    instagram_caption: `${title}\n\nShort version: practical updates, source-backed context, and what to learn next.\n\n#softwareengineering #ai #developernews`,
    instagram_alt_text: slides.map((slide) => `Slide ${slide.position}: ${slide.title}. ${slide.body}`).join(' '),
    astro_markdown: buildFallbackAstroMarkdown(title, briefStories, sources),
    stories: briefStories,
    sources,
  };
}

function buildFallbackAstroMarkdown(
  title: string,
  stories: WeeklyBriefDraft['stories'],
  sources: WeeklyBriefDraft['sources'],
): string {
  const storySections = stories.map((story) => [
    `## ${story.position}. ${story.story_angle}`,
    '',
    '### What happened',
    story.story_angle,
    '',
    '### Why engineers should care',
    story.why_it_matters,
    '',
    '### Practical takeaway',
    story.practical_takeaway,
  ].join('\n')).join('\n\n');

  return [
    `# ${title}`,
    '',
    'A practical weekly roundup of AI, developer tools, open source, and software engineering updates.',
    '',
    storySections,
    '',
    '## Sources',
    '',
    ...sources.map((source) => `- [${source.label}](${source.url ?? '#'})`),
  ].join('\n');
}

function buildFallbackQualityReview(draft: WeeklyBriefDraft) {
  const issues = draft.instagram_slides.length > 8
    ? [{ severity: 'error' as const, field: 'instagram_slides', message: 'Carousel exceeds 8 slides.' }]
    : [];

  return {
    passed: issues.length === 0,
    issues,
    fact_check_notes: 'Fallback review checked basic structure and slide count; source-grounding remains visible in the draft.',
    style_notes: 'Fallback review found the draft concise enough for an engineer-facing weekly brief.',
  };
}

function normalizeBriefSources(story: ContentStoryContext): WeeklyBriefDraft['sources'] {
  const rawSources = story.sources?.length
    ? story.sources
    : [{ label: story.title, url: story.url, publisher: story.sourceName }];

  return dedupeSources(rawSources.map((source) => ({
    label: source.label,
    url: source.url,
    publisher: source.publisher,
  })));
}

function dedupeSources(sources: WeeklyBriefDraft['sources']): WeeklyBriefDraft['sources'] {
  const seen = new Set<string>();
  const result: WeeklyBriefDraft['sources'] = [];
  for (const source of sources) {
    const key = `${source.url ?? ''}:${source.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(source);
  }
  return result.length > 0 ? result : [{ label: 'DevBrief source context' }];
}

function verificationFrame(status: VerificationStatus): string {
  if (status === 'OFFICIAL_CONFIRMED' || status === 'MULTI_SOURCE_CONFIRMED') {
    return 'The supplied source context supports stating this as confirmed';
  }
  if (status === 'RESEARCH_PREPRINT') {
    return 'Frame this as research or early evidence, not settled fact';
  }
  if (status === 'COMMUNITY_SIGNAL_ONLY') {
    return 'Frame this as a community signal or trend, not confirmed news';
  }
  if (status === 'RUMOR') {
    return 'Label this as unconfirmed and require manual approval before publishing';
  }
  if (status === 'OPINION') {
    return 'Attribute this as opinion or analysis';
  }
  return 'Use cautious wording because verification is incomplete';
}

function getCurrentUtcWeekWindow(): { weekStart: Date; weekEnd: Date } {
  const now = new Date();
  const day = now.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;
  const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysSinceMonday));
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekStart.getUTCDate() + 6);
  weekEnd.setUTCHours(23, 59, 59, 999);
  return { weekStart, weekEnd };
}

async function writeAstroMarkdownDraft(draft: WeeklyBriefDraft, pubDate: Date): Promise<string> {
  const contentDir = resolveContentDir(ASTRO_CONTENT_DIR);
  const filePath = resolve(contentDir, `${draft.slug}.md`);
  const frontmatter = [
    '---',
    `title: ${JSON.stringify(draft.title)}`,
    `description: ${JSON.stringify(draft.summary)}`,
    `pubDate: ${pubDate.toISOString().slice(0, 10)}`,
    'category: "weekly-brief"',
    'draft: true',
    'tags: ["ai", "software-engineering", "developer-tools"]',
    'instagramPostId: null',
    'sources:',
    ...draft.sources.map((source) => [
      `  - title: ${JSON.stringify(source.label)}`,
      source.url ? `    url: ${JSON.stringify(source.url)}` : '    url: null',
    ].join('\n')),
    '---',
    '',
  ].join('\n');

  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${frontmatter}${draft.astro_markdown.trim()}\n`, 'utf8');
  return filePath;
}

function resolveContentDir(configuredPath: string): string {
  if (configuredPath.startsWith('/')) {
    return configuredPath;
  }
  return resolve(findWorkspaceRoot(process.cwd()), configuredPath);
}

function resolveGeneratedAssetPath(...segments: string[]): string {
  return resolve(findWorkspaceRoot(process.cwd()), GENERATED_ASSET_DIR, ...segments);
}

function findWorkspaceRoot(startDir: string): string {
  let current = startDir;
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = resolve(current, '..');
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return process.cwd();
}

function readCarouselSlidesFromAsset(metadata: unknown): CarouselSlideInput[] {
  if (!isPlainRecord(metadata)) {
    return [];
  }

  try {
    return coerceCarouselSlides(metadata['slides']);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid instagram_slides asset metadata: ${message}`);
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizePathSegment(value: string): string {
  const sanitized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return sanitized.length > 0 ? sanitized : 'brief';
}

async function loadRunBrief(runId: string) {
  const dbRunId = toDbId(runId);
  return prisma.weekly_brief.findFirst({
    where: {
      OR: [
        { run_id: dbRunId },
        {
          brief_stories: {
            some: {
              news_item: {
                source_links: {
                  some: {
                    raw_source_item: {
                      collected_in_run_id: dbRunId,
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
                    include: { source: true },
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
}

function ensureRunScopedSlug(slug: string, runId: string): string {
  const suffix = runId.slice(0, 8).toLowerCase();
  return slug.endsWith(`-${suffix}`) ? slug : `${slug}-${suffix}`;
}

function buildDraftFromBrief(brief: NonNullable<Awaited<ReturnType<typeof loadRunBrief>>>): WeeklyBriefDraft {
  const slideAsset = brief.content_assets.find((asset) => asset.type === 'instagram_slides');
  const altAsset = brief.content_assets.find((asset) => asset.type === 'instagram_alt_text');
  const markdownAsset = brief.content_assets.find((asset) => asset.type === 'astro_markdown');
  const slideMetadata = slideAsset?.metadata_json as { slides?: unknown; sources?: unknown } | null;
  const altMetadata = altAsset?.metadata_json as { altText?: unknown } | null;
  const markdownMetadata = markdownAsset?.metadata_json as { intro?: unknown; markdown?: unknown } | null;

  return weeklyBriefDraftSchema.parse({
    title: brief.title ?? 'Weekly DevBrief',
    slug: brief.slug ?? 'weekly-devbrief',
    summary: brief.summary ?? 'Generated weekly brief.',
    intro: typeof markdownMetadata?.intro === 'string' ? markdownMetadata.intro : 'Generated weekly brief.',
    instagram_slides: slideMetadata?.slides,
    instagram_caption: brief.instagram_caption ?? 'Generated weekly brief.',
    instagram_alt_text: typeof altMetadata?.altText === 'string' ? altMetadata.altText : 'Generated carousel alt text.',
    astro_markdown: typeof markdownMetadata?.markdown === 'string' ? markdownMetadata.markdown : '# Weekly DevBrief',
    stories: brief.brief_stories.map((story) => ({
      news_item_id: story.news_item_id.toString(),
      position: story.position,
      story_angle: story.story_angle ?? story.news_item.canonical_title,
      why_it_matters: story.why_it_matters ?? story.news_item.summary ?? story.news_item.canonical_title,
      practical_takeaway: story.practical_takeaway ?? 'Review the linked source before acting on this update.',
      sources: normalizeBriefSources(buildContentStoryContexts([story.news_item])[0]!),
    })),
    sources: Array.isArray(slideMetadata?.sources) ? slideMetadata.sources : [{ label: 'DevBrief source context' }],
  });
}

// ─── Main workflow processor ──────────────────────────────────────────────────

async function processWeeklyBrief(runId: string): Promise<void> {
  const dbRunId = toDbId(runId);
  await prisma.workflow_run.findUniqueOrThrow({ where: { id: dbRunId } });

  // Mark run as started
  await prisma.workflow_run.update({
    where: { id: dbRunId },
    data: {
      status: 'COLLECTING',
      started_at: new Date(),
    },
  });

  for (const stepDef of WEEKLY_BRIEF_STEPS) {
    const step = await prisma.workflow_step.create({
      data: {
        run_id: dbRunId,
        step_name: stepDef.name,
        status: 'RUNNING',
        started_at: new Date(),
        attempts: 1,
        input_json: { step: stepDef.name, run_id: runId },
      },
    });

    await prisma.workflow_run.update({
      where: { id: dbRunId },
      data: { current_step: stepDef.name },
    });

    const handler = STEP_HANDLERS[stepDef.name as WorkflowStepName] ?? placeholderHandler;
    let output: Record<string, unknown>;

    try {
      output = await handler({ runId, stepId: step.id.toString() });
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
      where: { id: dbRunId },
      data: { status: next },
    });
  }

  await prisma.workflow_run.update({
    where: { id: dbRunId },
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
        where: { id: toDbId(runId) },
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
