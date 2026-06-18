import * as cheerio from 'cheerio';
import type { SourceDefinition } from '../source-definition.js';
import type { CollectedItem, CollectOptions } from '../collect.js';
import type { SourceAdapter } from './types.js';
import { fetchText } from '../http.js';
import { computeContentHash } from '../normalize.js';

function cleanText(value: string | undefined): string | undefined {
  const text = value?.replace(/\s+/g, ' ').trim();
  return text ? text : undefined;
}

export class AnthropicNewsAdapter implements SourceAdapter {
  supports(source: SourceDefinition): boolean {
    return source.id === 'anthropic-news';
  }

  async collect(source: SourceDefinition, opts: Required<CollectOptions>): Promise<CollectedItem[]> {
    const html = await fetchText(source.url, {
      fetchImpl: opts.fetchImpl,
      timeoutMs: opts.timeoutMs,
    });

    const $ = cheerio.load(html);
    const seen = new Set<string>();
    const items: CollectedItem[] = [];

    const anchors = $('article a[href], main a[href], a[href]')
      .filter((_i, el) => {
        const href = $(el).attr('href')?.trim() ?? '';
        return href.startsWith('/news/') && href !== '/news/' && href !== '/news';
      })
      .toArray();

    for (const anchor of anchors) {
      const el = $(anchor);
      const href = el.attr('href')?.trim();
      if (!href) continue;

      const url = new URL(href, source.url).toString();
      if (seen.has(url)) continue;

      const container = el.closest('article, li, section, div');
      const title =
        cleanText(el.attr('aria-label')) ??
        cleanText(el.attr('title')) ??
        cleanText(container.find('h1, h2, h3, h4').first().text()) ??
        cleanText(el.text());
      if (!title) continue;

      const timeText =
        container.find('time[datetime]').first().attr('datetime') ??
        container.find('time').first().text();
      const publishedAt = timeText ? new Date(timeText) : undefined;
      const published =
        publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : undefined;

      const rawText =
        cleanText(container.find('p').first().text()) ??
        cleanText(container.text()) ??
        undefined;

      const contentHash = computeContentHash({ url, title });

      items.push({
        externalId: url,
        title,
        url,
        publishedAt: published,
        rawText,
        metadata: {
          source: 'anthropic-news',
        },
        contentHash,
      });
      seen.add(url);
    }

    if (items.length === 0) {
      throw new Error('Anthropic News: zero items parsed — selectors may be stale');
    }

    return items;
  }
}
