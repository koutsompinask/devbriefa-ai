import Parser from 'rss-parser';
import type { SourceDefinition } from '../source-definition.js';
import type { CollectedItem, CollectOptions } from '../collect.js';
import type { SourceAdapter } from './types.js';
import { fetchText } from '../http.js';
import { computeContentHash } from '../normalize.js';

type CustomItem = {
  contentEncoded?: string;
  // Some feeds emit dc:creator multiple times (array) or as an object
  // ({ _: 'name', $: {...} }), so this is not always a string at runtime.
  dcCreator?: unknown;
};

// Safely extract the first usable string from a feed field that may be a
// string, an array of strings, or an rss-parser-wrapped object. Returns
// undefined when nothing usable is present.
function pickString(v: unknown): string | undefined {
  if (typeof v === 'string') {
    const t = v.trim();
    return t || undefined;
  }
  if (Array.isArray(v)) {
    for (const el of v) {
      const s = pickString(el);
      if (s) return s;
    }
    return undefined;
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return pickString(o['_']) ?? pickString(o['name']);
  }
  return undefined;
}

const parser = new Parser<Record<string, unknown>, CustomItem>({
  customFields: {
    item: [
      ['content:encoded', 'contentEncoded'],
      ['dc:creator', 'dcCreator'],
    ],
  },
});

export async function parseRssXmlAsync(xml: string): Promise<CollectedItem[]> {
  const feed = await parser.parseString(xml);
  const items: CollectedItem[] = [];

  for (const item of feed.items) {
    const title = item.title?.trim();
    if (!title) continue;

    // URL: prefer link, fallback to guid if it looks like a URL
    let url = item.link?.trim() ?? '';
    if (!url && item.guid && (item.guid.startsWith('http://') || item.guid.startsWith('https://'))) {
      url = item.guid;
    }
    if (!url) continue; // skip items without a usable URL

    const author = pickString(item.dcCreator) ?? pickString(item.creator);

    let publishedAt: Date | undefined;
    if (item.isoDate) {
      const d = new Date(item.isoDate);
      if (!isNaN(d.getTime())) publishedAt = d;
    } else if (item.pubDate) {
      const d = new Date(item.pubDate);
      if (!isNaN(d.getTime())) publishedAt = d;
    }

    const rawText = (item.contentSnippet ?? item.content)?.trim();
    const rawHtml = (item.contentEncoded ?? item.content)?.trim();

    const externalId = item.guid?.trim();

    const categories = item.categories;
    const metadata: Record<string, unknown> = {};
    if (categories && categories.length > 0) {
      metadata['categories'] = categories;
    }

    const contentHash = computeContentHash({ url, title });

    items.push({
      externalId: externalId || undefined,
      title,
      url,
      author,
      publishedAt,
      rawText: rawText || undefined,
      rawHtml: rawHtml || undefined,
      metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
      contentHash,
    });
  }

  return items;
}

export class RssAdapter implements SourceAdapter {
  supports(source: SourceDefinition): boolean {
    return source.type === 'rss' || source.type === 'json';
  }

  async collect(source: SourceDefinition, opts: Required<CollectOptions>): Promise<CollectedItem[]> {
    const xml = await fetchText(source.url, {
      fetchImpl: opts.fetchImpl,
      timeoutMs: opts.timeoutMs,
    });
    return parseRssXmlAsync(xml);
  }
}
