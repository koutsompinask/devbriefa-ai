import type { SourceDefinition } from './source-definition.js';
import { mapWithConcurrency } from './concurrency.js';

// ─── Public types ─────────────────────────────────────────────────────────────

export interface CollectedItem {
  externalId?: string;
  title: string;
  url: string;
  author?: string;
  publishedAt?: Date;
  rawText?: string;
  rawHtml?: string;
  metadata?: Record<string, unknown>;
  contentHash: string;
}

export interface SourceCollectionResult {
  sourceId: string;
  ok: boolean;
  items: CollectedItem[];
  fetchedCount: number;
  error?: string;
  durationMs: number;
}

export interface CollectOptions {
  fetchImpl?: typeof fetch;
  sinceDays?: number;
  timeoutMs?: number;
  concurrency?: number;
  hnLimit?: number;
}

// ─── Adapters (imported lazily to avoid circular deps) ──────────────────────

import { RssAdapter } from './adapters/rss.adapter.js';
import { HackerNewsAdapter } from './adapters/hackernews.adapter.js';
import { GitHubTrendingAdapter } from './adapters/github-trending.adapter.js';
import { AnthropicNewsAdapter } from './adapters/anthropic-news.adapter.js';
import type { SourceAdapter } from './adapters/types.js';

const ADAPTERS: SourceAdapter[] = [
  new HackerNewsAdapter(),
  new AnthropicNewsAdapter(),
  new GitHubTrendingAdapter(),
  new RssAdapter(),
];

function resolveAdapter(source: SourceDefinition): SourceAdapter | undefined {
  return ADAPTERS.find((a) => a.supports(source));
}

// ─── Time-window filter ───────────────────────────────────────────────────────

function isWithinWindow(item: CollectedItem, cutoff: Date): boolean {
  if (!item.publishedAt) return true; // keep items without a date (lenient)
  return item.publishedAt >= cutoff;
}

// ─── Collect from one source ─────────────────────────────────────────────────

export async function collectFromSource(
  source: SourceDefinition,
  opts: CollectOptions = {},
): Promise<SourceCollectionResult> {
  const required: Required<CollectOptions> = {
    fetchImpl: opts.fetchImpl ?? globalThis.fetch,
    sinceDays: opts.sinceDays ?? 7,
    timeoutMs: opts.timeoutMs ?? 15_000,
    concurrency: opts.concurrency ?? 5,
    hnLimit: opts.hnLimit ?? 60,
  };

  const start = Date.now();
  const adapter = resolveAdapter(source);

  if (!adapter) {
    return {
      sourceId: source.id,
      ok: false,
      items: [],
      fetchedCount: 0,
      error: 'no adapter for source type',
      durationMs: Date.now() - start,
    };
  }

  try {
    const raw = await adapter.collect(source, required);

    // Apply time window
    const cutoff = new Date(Date.now() - required.sinceDays * 86_400_000);
    const windowed = raw.filter((item) => isWithinWindow(item, cutoff));

    // Dedup within this batch by contentHash
    const seen = new Set<string>();
    const deduped: CollectedItem[] = [];
    for (const item of windowed) {
      if (!seen.has(item.contentHash)) {
        seen.add(item.contentHash);
        deduped.push(item);
      }
    }

    return {
      sourceId: source.id,
      ok: true,
      items: deduped,
      fetchedCount: raw.length,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      sourceId: source.id,
      ok: false,
      items: [],
      fetchedCount: 0,
      error: String(err instanceof Error ? err.message : err).slice(0, 500),
      durationMs: Date.now() - start,
    };
  }
}

// ─── Collect from all sources ─────────────────────────────────────────────────

export async function collectAll(
  sources: SourceDefinition[],
  opts: CollectOptions = {},
): Promise<SourceCollectionResult[]> {
  const concurrency = opts.concurrency ?? 5;
  return mapWithConcurrency(sources, concurrency, (source) =>
    collectFromSource(source, opts),
  );
}
