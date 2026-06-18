import * as cheerio from 'cheerio';
import type { SourceDefinition } from '../source-definition.js';
import type { CollectedItem, CollectOptions } from '../collect.js';
import type { SourceAdapter } from './types.js';
import { fetchText } from '../http.js';
import { computeContentHash } from '../normalize.js';

export class GitHubTrendingAdapter implements SourceAdapter {
  supports(source: SourceDefinition): boolean {
    return source.id === 'github-trending';
  }

  async collect(source: SourceDefinition, opts: Required<CollectOptions>): Promise<CollectedItem[]> {
    const html = await fetchText('https://github.com/trending?since=weekly', {
      fetchImpl: opts.fetchImpl,
      timeoutMs: opts.timeoutMs,
    });

    const $ = cheerio.load(html);
    const rows = $('article.Box-row');

    if (rows.length === 0) {
      throw new Error('GitHub Trending: zero rows parsed — selectors may be stale');
    }

    const items: CollectedItem[] = [];

    rows.each((_i, row) => {
      const el = $(row);

      // href is like "/owner/repo"
      const href = el.find('h2 a').attr('href')?.trim();
      if (!href) return;

      const ownerRepo = href.replace(/^\//, '');
      const url = `https://github.com${href}`;
      const title = ownerRepo;

      const description = el.find('p').first().text().trim() || undefined;

      const language = el.find('[itemprop="programmingLanguage"]').text().trim() || undefined;

      // Parse stars from the star count link
      const starsText = el
        .find('a[href$="/stargazers"]')
        .text()
        .trim()
        .replace(/,/g, '');
      const stars = starsText ? parseInt(starsText, 10) : undefined;

      const metadata: Record<string, unknown> = {};
      if (language) metadata['language'] = language;
      if (stars !== undefined && !isNaN(stars)) metadata['stars'] = stars;

      const contentHash = computeContentHash({ url, title });

      items.push({
        externalId: ownerRepo,
        title,
        url,
        rawText: description,
        metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
        contentHash,
      });
    });

    return items;
  }
}
