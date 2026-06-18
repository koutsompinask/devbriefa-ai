import type { SourceDefinition } from '../source-definition.js';
import type { CollectedItem, CollectOptions } from '../collect.js';
import type { SourceAdapter } from './types.js';
import { fetchText } from '../http.js';
import { computeContentHash } from '../normalize.js';
import { mapWithConcurrency } from '../concurrency.js';

interface HNItem {
  id: number;
  type?: string;
  title?: string;
  url?: string;
  by?: string;
  time?: number;
  score?: number;
  descendants?: number;
  text?: string;
}

export class HackerNewsAdapter implements SourceAdapter {
  supports(source: SourceDefinition): boolean {
    return source.id === 'hacker-news';
  }

  async collect(source: SourceDefinition, opts: Required<CollectOptions>): Promise<CollectedItem[]> {
    const topJson = await fetchText(source.url, {
      fetchImpl: opts.fetchImpl,
      timeoutMs: opts.timeoutMs,
    });
    const allIds = JSON.parse(topJson) as number[];
    const ids = allIds.slice(0, opts.hnLimit);

    const hnItems = await mapWithConcurrency(ids, 8, async (id) => {
      try {
        const itemJson = await fetchText(
          `https://hacker-news.firebaseio.com/v0/item/${id}.json`,
          { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs },
        );
        return JSON.parse(itemJson) as HNItem;
      } catch {
        return null;
      }
    });

    const items: CollectedItem[] = [];
    for (const hnItem of hnItems) {
      if (!hnItem || hnItem.type !== 'story' || !hnItem.title) continue;

      const url = hnItem.url ?? `https://news.ycombinator.com/item?id=${hnItem.id}`;
      const publishedAt = hnItem.time ? new Date(hnItem.time * 1000) : undefined;
      const contentHash = computeContentHash({ url, title: hnItem.title });

      items.push({
        externalId: String(hnItem.id),
        title: hnItem.title,
        url,
        author: hnItem.by,
        publishedAt,
        rawText: hnItem.text?.trim() || undefined,
        metadata: {
          hnId: hnItem.id,
          score: hnItem.score,
          descendants: hnItem.descendants,
        },
        contentHash,
      });
    }

    return items;
  }
}
