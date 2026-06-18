# Phase 2 — Source Collection (Implementation Plan)

Status: **IMPLEMENTED & VERIFIED 2026-06-18** (see TASKLOG.md — Opus review fixed 1 RSS-adapter bug;
run 1 inserted 471 items, run-2 dedup confirmed at +3).
Owner-plan source: `devbrief_ai_final_plan.md` §7 (sources), §13 (`raw_source_item`), §18 (Phase 2).
Planned by: Opus (reasoning). Implemented by: Sonnet subagent. Reviewed/fixed/re-verified by: Opus.

Builds directly on the Phase 1 spine (`plans/phase-1-foundation.md`). **No throwaway code** — the
adapters, hashing, and dedup built here are the real ones used by every later phase.

## Goal & deliverable

Make the **COLLECTING** step do real work: fetch candidate stories from the curated registry,
normalize them, content-hash them, and persist deduplicated `raw_source_item` rows. The other six
steps (DEDUPLICATING…RENDERING) stay placeholders for now.

When Phase 2 is done:

1. `pnpm db:seed` upserts the curated registry into the `source` table.
2. Triggering a weekly run drives COLLECTING to fetch from all enabled sources and insert
   **real** `raw_source_item` rows (deduped), then continues through the placeholder steps to
   `READY_FOR_REVIEW`.
3. The dashboard shows the collected items for a run and a read-only list of sources.

## Environment facts (verified 2026-06-18)

- Node v22.20.0 (global `fetch`, `AbortController`, `AbortSignal.timeout` all available). pnpm 11.7.0.
- Docker: Postgres on host port **5433**, Redis on **6379** (both healthy). API on **3002**.
  `.env` already reflects this; **do not** touch `.env.example` defaults.
- Outbound HTTPS works in this sandbox: HN API, `github.blog/feed/`, and `github.com/trending`
  all returned 200. **A live smoke test is the primary verification path.**
- `source` and `raw_source_item` tables are currently **empty** — schema changes below are safe
  (no data migration needed).

## Locked technical decisions (decided by planner — implement as-is, do not redesign)

1. **Registry → DB seed; DB is operational source of truth.** `@devbrief/sources` `SOURCES` is the
   curated *seed list*. Seed upserts each into the `source` table **using the registry slug as the
   primary key** (e.g. `id: 'github-blog'`). Slugs as PKs keep `raw_source_item.source_id`
   human-readable and make the seed idempotent. COLLECTING reads enabled sources **from the DB**,
   not from the registry directly (so a future dashboard can toggle `enabled`).

2. **`content_hash` is source-independent** = `sha256(normalizedUrl)`, or `sha256(normalizedTitle)`
   when there is no usable URL. The same article from two feeds gets the **same** hash → trivial
   cross-source grouping later (Phase 3 dedup can do a cheap exact-match pre-pass on `content_hash`).

3. **Dedup scope = per source, across runs** via a new `@@unique([source_id, content_hash])` and
   `createMany({ skipDuplicates: true })`. Rationale: a `raw_source_item` means "source X reported
   article Y". The same URL from two *different* sources is kept as two rows (preserves the
   multi-source signal that Phase 3 verification needs); the same URL from the *same* source on a
   later run is skipped. Semantic cross-source collapse into `news_item` remains the Phase 3
   DEDUPLICATING step.

4. **Items are stamped with the run that first collected them** via a new nullable
   `raw_source_item.collected_in_run_id`. This powers `GET /api/runs/:id/items` and the dashboard
   "collected items" panel. Because inserts are deduped, an item keeps the *first* run id that saw
   it (acceptable — represents first-seen).

5. **Per-source failure never fails the run.** COLLECTING catches per-source errors, records them
   in the step `output_json`, and proceeds. The step only throws (→ run `FAILED`) on a catastrophic
   error like the DB being unreachable.

6. **Ingestion logic lives entirely in `@devbrief/sources`; persistence lives in the worker.**
   Adapters fetch + normalize + compute `contentHash` and return plain `CollectedItem[]`. The worker
   maps those to Prisma rows (adding `source_id`, `collected_in_run_id`) and bulk-inserts. Sources
   never imports `@devbrief/db`.

7. **`fetch` is dependency-injectable** (`opts.fetchImpl`, default `globalThis.fetch`) and parsing
   helpers (`parseRssXml`, `normalizeUrl`, `computeContentHash`) are exported so logic is unit-testable
   offline even though live network is available here.

8. **Time window:** default `sinceDays = 7`. Items with a `publishedAt` older than the window are
   dropped; items **without** a date are kept (lenient). Configurable per call.

## Schema changes — `packages/db/prisma/schema.prisma`

Edit `model raw_source_item`:

```prisma
model raw_source_item {
  id           String   @id @default(cuid())
  source_id    String
  external_id  String?
  title        String
  url          String
  author       String?
  published_at DateTime?
  fetched_at   DateTime @default(now())
  raw_text     String?
  raw_html     String?
  metadata_json Json?
  content_hash String
  collected_in_run_id String?            // NEW

  source           source        @relation(fields: [source_id], references: [id])
  collected_in_run workflow_run? @relation(fields: [collected_in_run_id], references: [id])  // NEW

  @@unique([source_id, content_hash])    // NEW — the dedup key
  @@index([source_id])
  @@index([content_hash])
  @@index([collected_in_run_id])          // NEW
}
```

Add the back-relation to `model workflow_run`:

```prisma
  collected_items raw_source_item[]       // NEW
```

Migration name: **`phase2_source_collection`**. The `db:migrate` script hardcodes `--name init`,
so run this migration with the explicit command (see verification order). Then `pnpm db:generate`.

## `packages/sources` (`@devbrief/sources`) — the real ingestion layer

### Deps to add to `packages/sources/package.json`

```jsonc
"dependencies": {
  "rss-parser": "^3.13.0",   // RSS + Atom parsing
  "cheerio": "^1.0.0"        // GitHub Trending HTML parsing
}
```

`rss-parser` is CJS with a default export → `import Parser from 'rss-parser'` (esModuleInterop is on
via tsconfig). `cheerio` v1 → `import * as cheerio from 'cheerio'`. Both ship their own types.

### Public types & API (add to exports)

```ts
export interface CollectedItem {
  externalId?: string;
  title: string;
  url: string;
  author?: string;
  publishedAt?: Date;
  rawText?: string;
  rawHtml?: string;
  metadata?: Record<string, unknown>;
  contentHash: string;            // computed during normalization
}

export interface SourceCollectionResult {
  sourceId: string;
  ok: boolean;
  items: CollectedItem[];         // [] when ok === false
  fetchedCount: number;           // pre-dedup count the adapter produced
  error?: string;
  durationMs: number;
}

export interface CollectOptions {
  fetchImpl?: typeof fetch;       // default globalThis.fetch
  sinceDays?: number;             // default 7
  timeoutMs?: number;             // default 15000
  concurrency?: number;           // default 5 (sources fetched in parallel)
  hnLimit?: number;               // default 60 (top HN stories)
}

export async function collectFromSource(source: SourceDefinition, opts?: CollectOptions): Promise<SourceCollectionResult>;
export async function collectAll(sources: SourceDefinition[], opts?: CollectOptions): Promise<SourceCollectionResult[]>;

// also export for testing/reuse:
export function normalizeUrl(raw: string): string;
export function computeContentHash(input: { url?: string; title: string }): string;
export function parseRssXml(xml: string): CollectedItem[]; // pure, no network
```

### File layout

```
packages/sources/src/
  index.ts                      # barrel: re-export everything below
  source-definition.ts          # (exists) — add `export type SourceType = 'rss'|'api'|'json'|'scrape'`
  source-registry.ts            # (exists) — ADD github-trending source (see below)
  collect.ts                    # collectAll / collectFromSource orchestration + adapter resolution
  normalize.ts                  # normalizeUrl, normalizeTitle, computeContentHash (node:crypto sha256)
  http.ts                       # fetchText(url, opts): timeout(AbortSignal.timeout) + UA + 1 retry
  concurrency.ts                # mapWithConcurrency(items, limit, fn) — tiny, no dep
  adapters/
    types.ts                    # SourceAdapter interface
    rss.adapter.ts              # type 'rss' (and 'json'/atom)
    hackernews.adapter.ts       # source id 'hacker-news'
    github-trending.adapter.ts  # source id 'github-trending'
```

### Adapter contract (`adapters/types.ts`)

```ts
export interface SourceAdapter {
  /** true if this adapter handles the given source */
  supports(source: SourceDefinition): boolean;
  /** fetch + normalize; throw on failure (collect.ts wraps into SourceCollectionResult) */
  collect(source: SourceDefinition, opts: Required<CollectOptions>): Promise<CollectedItem[]>;
}
```

Resolution order in `collect.ts`: try `hackernews`, then `github-trending`, then `rss` (matches
`type === 'rss'` or `'json'`). If none supports it → `SourceCollectionResult{ ok:false, error:'no adapter' }`.
`collectAll` runs sources through `mapWithConcurrency(concurrency)`, each wrapped in try/catch →
`SourceCollectionResult`, applies the `sinceDays` window filter, and dedups *within a single source's
batch* by `contentHash` before returning (so the same item appearing twice in one feed counts once).

### `http.ts`

`fetchText(url, { fetchImpl, timeoutMs })`: calls `fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs),
headers: { 'User-Agent': 'DevBrief-AI/0.1 (+https://github.com/devbrief-ai)', 'Accept': '*/*' } })`.
One retry on network error or HTTP ≥ 500 (short fixed backoff, e.g. `await sleep(500)` — implement a
local sleep; do not use timers that rely on `Date.now`). Throw on final failure with a useful message.

### `normalize.ts`

- `normalizeUrl(raw)`: `new URL(raw)` in try/catch; lowercase protocol+host; drop default ports;
  delete fragment; strip tracking params (`utm_*`, `ref`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`,
  `igshid`); sort remaining query params; strip a trailing `/` from a non-root path. On parse
  failure return `raw.trim()`.
- `normalizeTitle(t)`: trim, collapse internal whitespace, lowercase.
- `computeContentHash({url,title})`: `sha256(url ? normalizeUrl(url) : normalizeTitle(title))` hex,
  via `node:crypto`.

### RSS adapter (`rss.adapter.ts`)

`supports`: `type === 'rss' || type === 'json'` (json feeds are rare; treat as rss for now).
`collect`: `fetchText(source.url)` → `parseRssXml(xml)`. `parseRssXml` builds `new Parser()` and
`await parser.parseString(xml)`; map each item:

| feed field | CollectedItem |
|---|---|
| `title` | `title` (skip item if missing) |
| `link` | `url` (fallback `guid` if it's a URL) |
| `creator` / `author` / `dc:creator` | `author` |
| `isoDate` ?? `pubDate` | `publishedAt` (parse to Date; undefined if unparseable) |
| `contentSnippet` ?? `content` | `rawText` (trim) |
| `content:encoded` ?? `content` | `rawHtml` |
| `guid` ?? `id` | `externalId` |
| `categories` | `metadata.categories` |

Compute `contentHash` via `computeContentHash`. (`parseRssXml` is pure → unit-testable with a fixture.)

### Hacker News adapter (`hackernews.adapter.ts`)

`supports`: `source.id === 'hacker-news'`.
`collect`: `fetchText(topstories.json)` → JSON array of ids → take first `hnLimit` (default 60) →
`mapWithConcurrency(8, id => fetchText(item/{id}.json))`. For each item JSON `{id,title,url?,by,time,
score,descendants,type,text}`: keep only `type === 'story'`; map
`url = item.url ?? https://news.ycombinator.com/item?id=${id}`, `externalId = String(id)`,
`author = by`, `publishedAt = new Date(time*1000)`, `rawText = text` (Ask/Show HN),
`metadata = { hnId:id, score, descendants }`. Hash via `computeContentHash`.

### GitHub Trending adapter (`github-trending.adapter.ts`) — best-effort

`supports`: `source.id === 'github-trending'`.
`collect`: `fetchText('https://github.com/trending?since=weekly')` → `cheerio.load(html)` →
`$('article.Box-row')`. Per row: anchor `h2 a` → `href` (`/owner/repo`); `url = 'https://github.com'+href`;
`title = owner/repo` (trim/collapse the href); `rawText = $('p', row).text().trim()` (description);
`metadata = { language: $('[itemprop=programmingLanguage]',row).text().trim() || undefined, stars: <parsed from the star anchor> }`; `externalId = ownerRepo`; no `publishedAt`. Selectors are
brittle — if zero rows parse, **throw** so `collect.ts` records `ok:false` (the run still succeeds).

### Registry change (`source-registry.ts`)

Add one source so the GitHub Trending adapter is exercised:

```ts
{
  id: 'github-trending',
  name: 'GitHub Trending',
  type: 'scrape',
  url: 'https://github.com/trending',
  categories: ['open-source', 'developer-tools'],
  trustLevel: 'medium',
  weight: 0.55,
  enabled: true,
},
```

## `packages/db` — seed

Create `packages/db/prisma/seed.ts`:

```ts
import { SOURCES } from '@devbrief/sources';
import { prisma } from '../src/index.js';

async function main() {
  for (const s of SOURCES) {
    await prisma.source.upsert({
      where: { id: s.id },
      update: { name: s.name, type: s.type, url: s.url, categories: s.categories,
                trust_level: s.trustLevel, weight: s.weight, enabled: s.enabled },
      create: { id: s.id, name: s.name, type: s.type, url: s.url, categories: s.categories,
                trust_level: s.trustLevel, weight: s.weight, enabled: s.enabled },
    });
  }
  const count = await prisma.source.count();
  console.log(`[seed] upserted ${SOURCES.length} sources; source table now has ${count} rows`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
```

Wire-up in `packages/db/package.json`:
- add script `"seed": "dotenv -e ../../.env -- tsx prisma/seed.ts"`
- add devDeps `"@devbrief/sources": "workspace:*"` and `"tsx": "^4.19.2"`.

Root `package.json`: add `"db:seed": "pnpm --filter @devbrief/db run seed"`.

## `apps/worker` — real COLLECTING + step-handler dispatch

Add dep `"@devbrief/sources": "workspace:*"` to `apps/worker/package.json`.

Refactor the step loop into a **handler map** (sets up Phases 3–7 cleanly):

```ts
type StepHandler = (ctx: { runId: string; stepId: string }) => Promise<Record<string, unknown>>;
const STEP_HANDLERS: Partial<Record<WorkflowStepName, StepHandler>> = {
  COLLECTING: runCollecting,
  // others fall through to placeholderHandler
};
```

The loop (keep existing run-state advancement via `nextState`): for each step, create the
`workflow_step` row (RUNNING), set `current_step`, call `STEP_HANDLERS[step] ?? placeholderHandler`,
store the returned object as `output_json`, mark `SUCCEEDED`, advance state. On throw: mark step +
run `FAILED` (unchanged from Phase 1).

`placeholderHandler`: same ~600ms sleep + placeholder object as today (for the six not-yet-real steps).

`runCollecting({ runId })`:
1. `const dbSources = await prisma.source.findMany({ where: { enabled: true } });`
   If empty → log a warning, return `{ warning: 'no enabled sources — run db:seed', totals: {...zeros} }`.
2. Map each DB row → `SourceDefinition` (`categories` is `Json` → cast to `string[]`; `trust_level` →
   `trustLevel`; `type` cast to `SourceType`).
3. `const results = await collectAll(defs, { sinceDays: 7 });`
4. For each `ok` result: build rows
   `{ source_id, collected_in_run_id: runId, external_id, title, url, author, published_at,
      raw_text, raw_html, metadata_json, content_hash }` and
   `await prisma.raw_source_item.createMany({ data: rows, skipDuplicates: true })`.
5. Return a summary `output_json`:
   ```ts
   {
     totals: { sources: results.length, ok: <#ok>, failed: <#failed>,
               fetched: <sum items>, inserted: <sum createMany.count>, skipped: <fetched-inserted> },
     perSource: results.map(r => ({ sourceId, ok, fetched: r.items.length,
               inserted: <count>, skipped, error: r.error, durationMs })),
   }
   ```
Truncate any per-source `error` string to a sane length. Never let one source abort the step.

## `apps/api-server` — new read endpoints

Add (Fastify, same style as existing routes):

- `GET /api/sources` → `prisma.source.findMany({ orderBy: { name: 'asc' } })`.
- `GET /api/runs/:id/items` →
  ```ts
  prisma.raw_source_item.findMany({
    where: { collected_in_run_id: req.params.id },
    include: { source: { select: { id: true, name: true } } },
    orderBy: [{ published_at: 'desc' }, { fetched_at: 'desc' }],
    take: 500,
  });
  ```
- `GET /api/items` → recent items across all runs, `take: Number(req.query.limit ?? 100)` (cap 500),
  same `include`, ordered by `fetched_at desc`. (Standalone recent-items view.)

(Leave `/cancel` and `/retry` stubs as-is — out of Phase 2 scope.)

## `apps/web-dashboard` — show sources & collected items

1. **Nav** (`src/app/layout.tsx`): add a `Sources` link next to `Runs`.
2. **`/sources` page** (`src/app/sources/page.tsx`, client component, polls once / no poll needed):
   fetch `${API_BASE}/api/sources`; render a Bootstrap table — Name, Type (badge), Categories
   (joined), Trust, Weight, Enabled (✓/✗ badge). Read-only (CRUD is a later phase).
3. **Run detail** (`src/app/runs/[id]/page.tsx`):
   - Add `output_json` to the `WorkflowStep` interface.
   - After the steps table, add a **Collected items** card: fetch `${API_BASE}/api/runs/${id}/items`
     (alongside the existing run fetch). If the COLLECTING step has `output_json.totals`, show a
     one-line summary (e.g. "142 items inserted from 14/15 sources"). Render a table: Title (link,
     `target=_blank`), Source name, Published date. Show an empty-state if none. Keep the existing
     1.5s poll; items can be fetched on the same tick (stop polling items once the run is terminal).

## Build & verification order (the implementer MUST run these, not just write files)

1. Write all files. **No git commits.**
2. `pnpm install` → succeeds (new deps: rss-parser, cheerio, tsx in db).
3. `docker compose up -d` → Postgres (5433) + Redis (6379) healthy (`docker ps`).
4. Apply the migration (explicit, since `db:migrate` hardcodes `--name init`):
   ```bash
   pnpm --filter @devbrief/db exec dotenv -e ../../.env -- \
     prisma migrate dev --name phase2_source_collection --schema=./prisma/schema.prisma
   ```
   then `pnpm db:generate`. Verify the new column/constraint via `psql -h localhost -p 5433 -U devbrief -d devbrief -c '\d raw_source_item'`.
5. `pnpm db:seed` → prints "upserted N sources"; verify `select count(*) from source;` ≈ 16.
6. `pnpm -r run typecheck` → clean (all 8 packages/apps).
7. **Live smoke test (browserless):**
   - Start worker + api-server in the background.
   - `curl -s -XPOST localhost:3002/api/runs/weekly-brief` → returns a run id.
   - Poll `curl -s localhost:3002/api/runs/<id>` until `READY_FOR_REVIEW` with 7 SUCCEEDED steps.
   - `curl -s localhost:3002/api/runs/<id>/items | head` and
     `select count(*) from raw_source_item where collected_in_run_id='<id>';` → **> 0** (expect 100s).
   - Inspect the COLLECTING step `output_json.totals` (via `GET /api/runs/:id`) — `inserted > 0`.
   - **Dedup check:** trigger a *second* run; its COLLECTING `inserted` should be ~0 (≪ first run)
     and total `raw_source_item` count should barely grow. This proves `skipDuplicates` + the unique
     constraint work.
   - Note: some specific feed URLs may be stale (e.g. OpenAI/Meta feeds change); individual per-source
     404/timeout is **expected and acceptable** — they show as `ok:false` in `perSource`. Acceptance is
     total `inserted > 0`, not every source succeeding.
8. `pnpm --filter @devbrief/web-dashboard build` → succeeds (manual click-through documented in README).
9. If live network is somehow blocked at implementation time, fall back to: a unit check of
   `parseRssXml(<fixture xml>)` and `computeContentHash`, plus a persistence/dedup check by inserting
   two synthetic `CollectedItem` batches — and **document** that live collection was not exercised.

## Acceptance criteria

- [ ] `pnpm install`, migration, `db:generate`, `db:seed`, `pnpm -r typecheck` all succeed.
- [ ] A weekly run drives COLLECTING to insert **> 0** real `raw_source_item` rows stamped with the
      run id, then reaches `READY_FOR_REVIEW` with 7 SUCCEEDED steps.
- [ ] COLLECTING `output_json` reports per-source fetched/inserted/skipped and tolerates per-source
      failures without failing the run.
- [ ] A second run inserts ~0 new rows (dedup via `@@unique([source_id, content_hash])` proven).
- [ ] `GET /api/sources` and `GET /api/runs/:id/items` return data; dashboard `/sources` lists sources
      and the run-detail page shows the collected items + summary; dashboard build succeeds.
- [ ] Sources package fetches over HTTP only (no DB import); worker owns persistence.

## Deliverables to report back

- List of files created/changed.
- **Exact verification evidence**: paste real outputs for install, the migration, `db:seed`, typecheck,
  the run-state progression, the two `raw_source_item` counts (run 1 vs run 2 dedup), and the
  COLLECTING `output_json.totals`. Note which sources failed and why (this is fine).
- Each acceptance-criteria item with pass/fail. All deviations + blockers. Update `TASKLOG.md`.
```
