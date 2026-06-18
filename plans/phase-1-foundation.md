# Phase 1 — Foundation (Implementation Plan)

Status: **IMPLEMENTED & VERIFIED 2026-06-18** (see TASKLOG.md for the Opus review fixes) ·
Owner-plan source: `devbrief_ai_final_plan.md` §5, §15–18
Planned by: Opus (reasoning). Implemented by: Sonnet subagent. Reviewed/fixed by: Opus.

## Goal & deliverable

Project runs locally and stores workflow state. Concretely, when Phase 1 is done:

1. `docker compose up -d` starts Postgres + Redis.
2. `pnpm db:migrate` creates the schema.
3. Running api-server + worker + dashboard, a user opens the dashboard, clicks **Trigger
   weekly run**, and watches a `workflow_run` walk through its states with one
   `workflow_step` row per state, ending at `READY_FOR_REVIEW`.

**Design rule — no throwaway code.** The workflow state machine, enums, run/step persistence,
queue wiring, and API contracts built here are the *real* ones used in later phases. The only
thing "fake" is that each step sleeps and writes placeholder output instead of doing real work.

## Locked technical choices (decided by planner)

- **Module system:** ESM everywhere (`"type": "module"`), TypeScript 5.x, `moduleResolution: NodeNext`.
- **Internal packages export TS source** (no dev build step): each exposes
  `"exports": { ".": "./src/index.ts" }`. Apps consume them as:
  - api-server & worker → run via `tsx watch src/index.ts`.
  - web-dashboard (Next.js App Router) → `transpilePackages: [...]` in `next.config.mjs`.
  - Exception: Prisma client is generated; `@devbrief/db` re-exports it.
- **No Turborepo** in Phase 1 — plain pnpm workspace scripts + `pnpm --parallel -r run dev`.
- **npm scope:** `@devbrief/*`.
- **Ports:** api-server `3001`, dashboard `3000`. Dashboard reaches API via
  `NEXT_PUBLIC_API_BASE_URL=http://localhost:3001`.
- **Env validation:** `@devbrief/config` loads root `.env` (dotenv) and validates with Zod.
- **git:** run `git init` + add `.gitignore`. No commits.
- **astro-site is deferred** (not in Phase 1 build list per plan §18); do not scaffold it now.

## Workspace layout to create

```
package.json                 root: scripts + devDeps (typescript, tsx, prisma, @types/node)
pnpm-workspace.yaml          packages: ['apps/*','packages/*']
tsconfig.base.json           shared compiler options
.gitignore  .nvmrc  .env.example  README.md  docker-compose.yml

packages/
  config/    @devbrief/config  — Zod-validated env loader, exports `env`
  db/        @devbrief/db      — prisma/schema.prisma + PrismaClient singleton + re-exported enums
  core/      @devbrief/core    — domain types, workflow state machine, step definitions
  sources/   @devbrief/sources — Source type + curated SOURCES registry (no fetching yet)

apps/
  api-server/    Fastify REST API
  worker/        BullMQ worker
  web-dashboard/ Next.js (App Router) + Bootstrap
```

## docker-compose.yml

Postgres 16 + Redis 7 exactly as plan §15 (user/pw/db = `devbrief`, ports 5432 / 6379, named
volumes `postgres_data`, `redis_data`).

## packages/config (`@devbrief/config`)

- Deps: `zod`, `dotenv`.
- Loads root `.env`, validates, exports typed `env`. Phase-1 **required**: `DATABASE_URL`,
  `REDIS_URL`. **Optional with defaults**: `NODE_ENV` (`development`), `API_PORT` (`3001`),
  `NEXT_PUBLIC_API_BASE_URL`. All LLM / R2 / Instagram keys present in schema but **optional**
  (not needed until later phases) so the app boots without them.

## packages/db (`@devbrief/db`)

- Deps: `@prisma/client`; devDeps: `prisma`.
- `prisma/schema.prisma`: datasource postgres from `env("DATABASE_URL")`, generator
  client-js. **Schema scope: see the open decision below.**
- `src/index.ts`: exports a singleton `prisma` (guard against hot-reload duplicate clients) and
  re-exports Prisma-generated enums/types so other packages import enums from `@devbrief/db`.
- Scripts: `generate`, `migrate` (`prisma migrate dev`), `studio`.

### Prisma models — full data model (plan §13), recommended scope

`source`, `raw_source_item`, `news_item`, `weekly_brief`, `brief_story`, `content_asset`,
`workflow_run`, `workflow_step`, `llm_call`, `publishing_record`. Model enums:

- `WorkflowRunState`: CREATED, COLLECTING, DEDUPLICATING, RANKING, VERIFYING, WRITING,
  REVIEWING, RENDERING, READY_FOR_REVIEW, WAITING_FOR_APPROVAL, PUBLISHING, PUBLISHED,
  FAILED, CANCELLED.
- `StepStatus`: PENDING, RUNNING, SUCCEEDED, FAILED, SKIPPED, WAITING_FOR_APPROVAL,
  APPROVED, PUBLISHED.
- `VerificationStatus`: OFFICIAL_CONFIRMED, MULTI_SOURCE_CONFIRMED, COMMUNITY_SIGNAL_ONLY,
  RUMOR, OPINION, RESEARCH_PREPRINT, UNKNOWN.
- `ContentStatus` (weekly_brief / content_asset): DRAFT_GENERATED, FACT_CHECKED,
  ASSETS_RENDERED, READY_FOR_REVIEW, APPROVED, PUBLISHING, PUBLISHED, FAILED.

Field lists follow plan §13; use `Json` for `*_json`, `DateTime` for timestamps, `@id @default(cuid())`,
`@@index` on FKs and `content_hash`.

## packages/core (`@devbrief/core`)

- Pure TS, no deps. Exports:
  - Domain TS types mirroring the DB rows where useful.
  - The **weekly-brief workflow definition**: ordered steps
    `['COLLECTING','DEDUPLICATING','RANKING','VERIFYING','WRITING','REVIEWING','RENDERING']`
    with display names, and the terminal state `READY_FOR_REVIEW`.
  - A small pure `nextState()` / transition guard the worker uses (real state machine).

## packages/sources (`@devbrief/sources`)

- Exports `SourceDefinition` type (id, name, type: 'rss'|'api'|'json'|'scrape', url, categories,
  trustLevel, weight, enabled) and a `SOURCES` array seeded with the plan §7 examples
  (GitHub Blog RSS, Hacker News API, etc.) — **structure only, no fetching** (Phase 2).

## apps/api-server (Fastify)

- Deps: `fastify`, `@fastify/cors`, `bullmq`, `ioredis`, `@devbrief/{config,db,core}`.
  devDeps: `tsx`.
- Sets up CORS for the dashboard origin, a BullMQ `Queue('weekly-brief')` on `REDIS_URL`.
- Endpoints (Phase 1 subset of plan §14):
  - `GET  /health` → `{ ok: true }`.
  - `GET  /api/runs` → recent `workflow_run`s (desc), with step counts.
  - `GET  /api/runs/:id` → run + its `workflow_step`s ordered.
  - `POST /api/runs/weekly-brief` → create a `workflow_run` (status `CREATED`), enqueue a
    BullMQ job carrying the run id, return the run.
  - (stub, return 501 or basic) `POST /api/runs/:id/cancel`, `/retry` — optional Phase 1.
- Listens on `API_PORT`.

## apps/worker (BullMQ)

- Deps: `bullmq`, `ioredis`, `@devbrief/{config,db,core}`; devDeps: `tsx`.
- `Worker('weekly-brief', processor, { connection })`. Processor:
  1. Load run, set `RUNNING`-equivalent first state.
  2. For each step in the core workflow definition: insert `workflow_step` (PENDING→RUNNING),
     `await sleep(~600ms)`, write placeholder `output_json`, mark `SUCCEEDED`, advance
     `workflow_run.current_step` + state via `nextState()`.
  3. End at `READY_FOR_REVIEW`. On throw: mark step + run `FAILED` with `error_message`.
- Graceful shutdown on SIGTERM/SIGINT.

## apps/web-dashboard (Next.js App Router + Bootstrap)

- Deps: `next`, `react`, `react-dom`, `bootstrap`, `react-bootstrap`.
- `next.config.mjs` with `transpilePackages` for the internal packages it imports (types only —
  prefer importing types from `@devbrief/core`).
- Import `bootstrap/dist/css/bootstrap.min.css` in the root layout.
- Pages (client components, fetch `NEXT_PUBLIC_API_BASE_URL`):
  - `/` → redirect to `/runs`.
  - `/runs` → table of runs + **Trigger weekly run** button (POST then refresh); poll every ~2s.
  - `/runs/[id]` → run header (state badge) + steps table; poll every ~1.5s until terminal.

## Root scripts (root package.json)

```
"dev":          "pnpm --parallel -r run dev"        // api, worker, web
"build":        "pnpm -r run build"
"db:generate":  "pnpm --filter @devbrief/db run generate"
"db:migrate":   "pnpm --filter @devbrief/db run migrate"
"db:studio":    "pnpm --filter @devbrief/db run studio"
"typecheck":    "pnpm -r run typecheck"
```

## Build & verification order (the agent must do this, not just write files)

1. Write all files. `git init`.
2. `pnpm install` → must succeed.
3. `docker compose up -d` → Postgres + Redis healthy.
4. Create root `.env` from `.env.example` with the docker DATABASE_URL/REDIS_URL.
5. `pnpm db:migrate -- --name init` then `pnpm db:generate` → tables created (verify via `psql` or `prisma studio`).
6. `pnpm -r run typecheck` → clean.
7. Smoke test the spine **without a browser**:
   - Start worker (`pnpm --filter @devbrief/worker dev`) and api-server in background.
   - `curl -s -XPOST localhost:3001/api/runs/weekly-brief` → returns a run id.
   - Poll `curl -s localhost:3001/api/runs/<id>` → state advances to `READY_FOR_REVIEW`
     with 7 `SUCCEEDED` steps.
8. `pnpm --filter @devbrief/web-dashboard build` → succeeds (browser click-through is manual,
   document it in README).

## Acceptance criteria

- [ ] `pnpm install`, `docker compose up -d`, `pnpm db:migrate`, `pnpm -r typecheck` all succeed.
- [ ] POST weekly-brief → worker drives a run to `READY_FOR_REVIEW` with 7 persisted steps (verified via curl).
- [ ] Dashboard builds and its pages render the runs list + detail against the API.
- [ ] `.env.example` documents every var; app boots with only DB+Redis set.
- [ ] README has a "Local dev quickstart" matching the steps above.

## Deliverables to report back

Summary of what was built, the exact verification output (curl run-state progression), any
deviations from this plan, and anything that needs a follow-up. Update `TASKLOG.md`.

---

## RESOLVED DECISION

**Prisma schema scope → FULL §13 model** (all 10 tables + 4 enums), confirmed by owner
2026-06-18. Build it in a single `prisma migrate dev --name init`.
