# Task Log

Status legend: `doing` · `done` · `blocked`. Newest first. Convert relative dates to absolute.

## 2026-06-18
- **done** — Refreshed the three stale source URLs in `packages/sources/src/source-registry.ts`.
  Plan: `plans/2026-06-18-source-registry-feed-refresh.md`.
  - **Updated:** `anthropic-news` → scrape `https://www.anthropic.com/news`;
    `meta-ai-blog` → `https://www.meta.com/blog/rss/`; `microsoft-ai-blog` →
    `https://news.microsoft.com/source/topics/ai/feed/`.
  - **Verification:** `pnpm --filter @devbrief/sources run typecheck`.

## 2026-06-18
- **done** — Side task: converted all entity primary keys and foreign keys from text/CUIDs to
  PostgreSQL bigint sequence-backed IDs.
  Plan: `plans/subtask-bigint-ids.md`.
  - **Schema/migrations:** updated `packages/db/prisma/schema.prisma` and all existing migration SQL so
    fresh databases create `BIGSERIAL`/`BigInt @default(autoincrement())` IDs across all entities.
    Added `source.slug` as the stable registry key because `source.id` is now database-generated.
  - **App adaptation:** regenerated the Prisma client after clearing stale generated artifacts, updated
    API bigint parsing/JSON serialization, updated worker Prisma-boundary ID handling, and switched
    source seeding to upsert by `slug`.
  - **Verification:** `prisma validate` passed; regenerated client now exposes bigint IDs; typecheck
    passed for `@devbrief/db`, `@devbrief/api-server`, `@devbrief/worker`, and `@devbrief/web-dashboard`.
- **done** — Phase 5 (Carousel rendering): implemented local HTML/CSS + Playwright PNG rendering,
  persisted carousel image assets, and dashboard previews.
  Plan: `plans/phase-5-carousel-rendering.md`.
  - **Rendering package:** added `@devbrief/rendering` with slide validation/coercion, a deterministic
    1080x1080 custom CSS carousel template, and a Playwright PNG renderer.
  - **Worker:** `RENDERING` now reads the Phase 4 `instagram_slides` asset, writes PNGs under
    `generated-assets/briefs/<brief>/carousel`, records one `instagram_slide_png` `content_asset` per
    slide, updates draft slide assets to `ASSETS_RENDERED`, and leaves the run ready for review.
  - **API/dashboard:** added a guarded local PNG preview endpoint for rendered content assets and a
    dashboard rendered-carousel preview section above the text slide fallback.
  - **Verification:** `pnpm install` updated the lockfile; `pnpm -r run typecheck` clean; dashboard build
    succeeded; direct renderer smoke generated two PNGs in `/tmp/devbrief-render-smoke` and visual check
    passed. Full workflow smoke could not complete in this mixed worktree: the first run hit the configured
    Gemini quota, and the fallback run was blocked before rendering by concurrent Phase 6 BigInt ID changes
    against the existing CUID database/runtime.
- **done** — Phase 4 (Content generation): all acceptance criteria passed.
  Plan: `plans/phase-4-content-generation.md`.
  - **Core content:** added `@devbrief/core` content schemas and prompt builders for weekly brief drafts,
    Instagram slides, captions, alt text, Astro Markdown, story angles, sources, and quality review.
  - **Schema:** migration `20260618154000_phase4_brief_run_link` adds nullable unique
    `weekly_brief.run_id` so generated briefs are tied directly to the workflow run that produced them.
  - **Worker:** implemented `WRITING`, `REVIEWING`, and the Phase 5 handoff `RENDERING`; drafts persist
    to `weekly_brief`, `brief_story`, and `content_asset`, and Astro Markdown is written under
    `apps/astro-site/src/content/briefs`. Later PNG rendering remains Phase 5.
  - **API/dashboard:** added run-scoped brief reads plus basic brief read APIs; run detail now previews the
    generated draft, slides, caption, alt text, story angles, Astro path, and quality-review notes.
  - **Verification:** applied migration and regenerated Prisma client; `pnpm -r run typecheck` clean;
    `pnpm --filter @devbrief/web-dashboard run build` succeeded. Smoke run `cmqjnsene000015z1oemo2sqw`
    reached `READY_FOR_REVIEW` and generated a 5-story draft. A follow-up duplicate-heavy run exposed
    the need for direct run/brief linking and workspace-root Astro path resolution; after the fix,
    smoke run `cmqjnxh0x000012on2w1qbe5l` reached `READY_FOR_REVIEW`, created brief
    `cmqjnxk6q00dnhyxdaxa5rxas`, wrote 4 content assets, and wrote
    `apps/astro-site/src/content/briefs/2026-06-15-weekly-devbrief-cmqjnxh0.md`.
- **done** — Agent delegation guidance update: captured the Phase 3 subagent lesson in
  `AGENTS.md` and `CLAUDE.md`; replaced the too-broad `.claude/agents/plan-implementer.md`
  with a narrow implementation-worker config; added generic `.agents/phase-implementor.md`.
  Plan: `plans/agent-delegation-guidance.md`. Verification: reviewed stale wording with `rg`
  and checked `git diff --stat`.
- **done** — Phase 3 (LLM adapters and scoring): all acceptance criteria passed.
  Plan: `plans/phase-3-llm-scoring.md`.
  - **Model-split note:** initial worker delegation was too broad and included validation/review-shaped
    work; stopped it and finished integration/review locally. Future worker tasks should be narrow,
    mechanical, and file-owned; validation remains with the main agent.
  - **LLM package:** added `@devbrief/llm` with provider interface (`generateText`, `generateJson<T>`,
    `embed`), Gemini/OpenAI/Anthropic adapters, deterministic fallback provider for no-key local runs,
    JSON parsing/hash helpers, provider factory, and `llm_call` logging wrapper.
  - **Core scoring:** added scoring schemas/prompts/utilities in `@devbrief/core`, including the locked
    plan §8 weighted final score and plan §9 verification statuses/rules.
  - **Schema:** migration `20260618143000_phase3_llm_scoring` adds `news_item.final_score`,
    `news_item.scoring_reasoning`, indexes, and `news_item_source` provenance links from raw items to
    deduped stories.
  - **Worker:** implemented `DEDUPLICATING`, `RANKING`, and `VERIFYING`; scoring is capped to the best
    60 candidates before LLM calls and selects up to 5 top stories. Later content/rendering steps remain
    Phase 4+ placeholders. Also made shutdown idempotent after smoke-test SIGINT surfaced a duplicate
    shutdown Redis-close error.
  - **API/dashboard:** added `GET /api/runs/:id/news-items`; run detail now shows scored stories with
    score, verification status, reasoning, and source labels.
  - **Verification:** `pnpm install`, `pnpm db:generate`, migration applied, `pnpm db:seed` → 16 sources,
    `pnpm -r run typecheck` clean (8/8), `pnpm --filter @devbrief/web-dashboard run build` succeeded.
    Smoke run `cmqjeisoe0000wbmjdlz8iy57` reached `READY_FOR_REVIEW` with 7 succeeded steps using the
    fallback LLM provider: inserted 4 new raw items, created 4 news items, 4 provenance links, 8 `llm_call`
    rows, scored 4 candidates, and verified all 4 as `COMMUNITY_SIGNAL_ONLY`. Existing Phase 2 duplicate
    data meant only 4 fresh items were inserted in this run; the Phase 3 path was still exercised.
- **done** — Phase 2 dashboard follow-up: removed polling from runs/run-items, added server-backed
  pagination and manual refresh controls. Plan: `plans/phase-2-dashboard-pagination-refresh.md`.
  Verification: `pnpm --filter @devbrief/api-server run typecheck`,
  `pnpm --filter @devbrief/web-dashboard run typecheck`,
  `pnpm --filter @devbrief/web-dashboard run build`.
- **done** — Phase 2 (Source collection): all acceptance criteria passed.
  Planned by Opus (`plans/phase-2-source-collection.md`), implemented by a Sonnet subagent,
  reviewed + re-verified + bug-fixed by Opus.
  - **Built:** real ingestion in `@devbrief/sources` — `rss.adapter` (rss-parser), `hackernews.adapter`
    (HN API, top 60, concurrency 8), `github-trending.adapter` (cheerio scrape, best-effort);
    `http.ts` (AbortSignal.timeout + UA + 1 retry), `normalize.ts` (URL normalization + sha256
    content hash), `concurrency.ts` (bounded pool), `collect.ts` (adapter resolution, 7-day window,
    in-batch dedup). Added `github-trending` to the registry (16 sources total).
  - **Schema:** migration `20260618120000_phase2_source_collection` — added
    `raw_source_item.collected_in_run_id` (+FK +index), `@@unique([source_id, content_hash])`
    (the dedup key), `workflow_run.collected_items` back-relation. Tables were empty → safe.
  - **Seed:** `packages/db/prisma/seed.ts` upserts the registry into `source` using the slug as PK
    (idempotent); `pnpm db:seed` → 16 rows. `@devbrief/sources`+`tsx` added to db devDeps.
  - **Worker:** refactored the step loop to a `STEP_HANDLERS` map; `COLLECTING` now reads enabled
    sources from DB, collects, bulk-inserts via `createMany({ skipDuplicates: true })` stamped with
    the run id, and writes a per-source `output_json` summary. Other 6 steps stay placeholders.
    `@devbrief/sources` added to worker deps.
  - **API:** `GET /api/sources`, `GET /api/runs/:id/items` (joins source name), `GET /api/items?limit=`.
  - **Dashboard:** `/sources` page + nav link; run-detail "Collected Items" panel with the COLLECTING
    summary header.
  - **Opus review caught & fixed 1 real bug:** the RSS adapter did `(item.dcCreator ?? item.creator
    ?? '').trim()`, which threw `.trim is not a function` for feeds (e.g. Google AI / blog.google)
    that emit `dc:creator` as an **array/object**. Replaced with a `pickString()` coercion that
    handles string | array | `{ _, name }` object forms. After the fix `google-ai-blog` collects.
  - **Verification (live, browserless, real network):** `pnpm install` ok; migration applied
    (`\d raw_source_item` shows the new column + `(source_id, content_hash)` UNIQUE); `db:seed`=16;
    `pnpm -r typecheck` clean (7/7). Smoke: POST → run drove to `READY_FOR_REVIEW` with 7 SUCCEEDED
    steps; **run 1 inserted 471 items** from 12/16 sources (totals fetched=1604, inserted=471).
    **Dedup proof — run 2 inserted only 3** (471→474 total), and those 3 were all `google-ai-blog`
    (which failed in run 1, now fixed); the 12 previously-succeeding sources inserted 0.
    `GET /api/sources`=16, `GET /api/runs/:id/items`=471 (with source names), `/api/items?limit=5`=5.
    Dashboard build succeeded (`/sources`, `/runs/[id]` routes present).
  - **Expected/acceptable failures:** 3 stale feed URLs — `anthropic-news` (404),
    `meta-ai-blog` (404), `microsoft-ai-blog` (410). Per-source failures don't fail the run; they're
    recorded in `output_json.perSource`. Follow-up: refresh those 3 feed URLs (registry edit only).
  - **Note:** `output_json.totals.skipped` = fetched − inserted, so it mixes window-filtered items
    with true DB-duplicate skips (per-source `skipped` is DB-dupes only). Cosmetic; the run-2 count
    is the authoritative dedup proof. The `db:migrate` script still hardcodes `--name init`, so
    future migrations must use the explicit `prisma migrate dev --name <x>` form (documented in the
    Phase 2 plan); consider generalizing it.
- **done** — Opus review of the Phase 1 scaffold + independent re-verification. Caught & fixed 3 issues:
  1. BullMQ Redis connection used `{ url: REDIS_URL }`, which ioredis **silently ignores**
     (falls back to localhost:6379) — rewrote api-server + worker to
     `new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })`. Only worked before because
     Redis happened to be on the default port.
  2. Two ioredis copies (apps' `^5.6.1`→5.11.1 vs BullMQ's pinned 5.10.1) caused a
     `ConnectionOptions` type mismatch — added `overrides: { ioredis: 5.10.1 }` to
     **pnpm-workspace.yaml** (pnpm v11 reads overrides there, not from package.json `pnpm.overrides`).
  3. Next.js reads `.env` from the app dir, not the monorepo root — added gitignored
     `apps/web-dashboard/.env.local` so the dashboard targets the local API on :3002.
  Re-verified unsandboxed: `pnpm -r typecheck` 8/8 clean; smoke test POST→worker→
  `READY_FOR_REVIEW` with 7 SUCCEEDED steps; `GET /api/runs` persists rows.
  Env note: the docker containers had stopped between runs — `docker compose up -d` restarts
  them and data persists via named volumes.
- **done** — Saved `.claude/agents/plan-implementer.md` (the Sonnet plan→code executor) for reuse in Phases 2–7.
- **done** — Phase 1 (Foundation): all acceptance criteria passed. Verification:
  - `pnpm install` succeeded (150 packages, build scripts allowed via pnpm-workspace.yaml).
  - Docker: postgres:16 on port 5433 (5432 taken by pharma-finance), redis:7 on port 6379.
  - `pnpm db:migrate` created migration `20260618084142_init` with all 10 tables + 4 enums.
  - `pnpm -r run typecheck` clean (7/7 packages).
  - Smoke test: POST /api/runs/weekly-brief → run `cmqj965jx000010qm80yiqpy9` →
    worker drove to `READY_FOR_REVIEW` with 7 SUCCEEDED steps in ~4.4s.
  - `pnpm --filter @devbrief/web-dashboard build` succeeded.
  - Deviations: API_PORT changed to 3002 in local .env (3001 taken by another project's
    Grafana); Postgres exposed on 5433 instead of 5432 (taken by pharma-finance-postgres).
    .env.example still documents the canonical defaults (3001, 5432).
- **done** — Planned Phase 1 with Opus, locked schema scope (full §13) with owner.
- **done** — `/init`: analyzed the plan, created `CLAUDE.md`, set up `plans/` and this task log.
