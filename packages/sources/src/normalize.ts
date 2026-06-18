import { createHash } from 'node:crypto';

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'ref', 'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'igshid',
]);

export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    // Lowercase protocol + host
    u.protocol = u.protocol.toLowerCase();
    u.hostname = u.hostname.toLowerCase();
    // Drop default ports
    if ((u.protocol === 'http:' && u.port === '80') ||
        (u.protocol === 'https:' && u.port === '443')) {
      u.port = '';
    }
    // Delete fragment
    u.hash = '';
    // Strip tracking params
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key) || key.startsWith('utm_')) {
        u.searchParams.delete(key);
      }
    }
    // Sort remaining query params
    u.searchParams.sort();
    // Strip trailing slash from non-root path
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.slice(0, -1);
    }
    return u.toString();
  } catch {
    return raw.trim();
  }
}

export function normalizeTitle(t: string): string {
  return t.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function computeContentHash(input: { url?: string; title: string }): string {
  const text = input.url ? normalizeUrl(input.url) : normalizeTitle(input.title);
  return createHash('sha256').update(text).digest('hex');
}
