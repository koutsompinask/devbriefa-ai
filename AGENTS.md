# AGENTS.md

This file provides guidance to OpenAI Codex and other AI coding agents when working with
code in this repository.

## Project state

This repo is implemented through **Phase 3 — LLM adapters and scoring**. The authoritative
product spec remains [`devbrief_ai_final_plan.md`](./devbrief_ai_final_plan.md) — read it
before architecture or scoping work because it contains the locked decisions, data model,
API surface, and 7 development phases. The current implementation also has phase-specific
plans under `plans/` and a dated execution record in `TASKLOG.md`; read those before
continuing a phase or starting the next one.

**DevBrief AI** is a weekly autonomous news pipeline for engineers: collect software/AI
news from a curated source registry → dedup → score/rank/verify with LLMs → generate an
Instagram carousel + an Astro blog post → render slides → upload to R2 → **human approves**
→ publish to Instagram. Source of truth is PostgreSQL; runs are persisted, resumable, and
visible in a dashboard.

## Working conventions (how to operate in this repo)

These are explicit requirements from the repo owner, not suggestions:

- **Plan, then implement, with a model split.** For any non-trivial task, first produce a
  written plan as a markdown file under `plans/` (this is *your* planning step, done with a
  strong reasoning model). Then hand only narrow, straightforward implementation tasks to a
  lighter/cheaper subagent or worker agent when available. Reserve high-reasoning effort for
  architecture, the scoring/ranking/verification logic, tricky integration glue, validation,
  review, and deciding whether the task is actually done.
- **Delegate mechanically, not judgment-heavy work.** A worker/subagent should receive a
  bounded write scope (specific files or directories), a concrete implementation checklist,
  and a clear instruction not to redesign, validate the whole system, update final task
  status, or run broad acceptance tests unless explicitly asked. The main agent owns:
  integration decisions, cross-file consistency, migrations, smoke tests, command output
  interpretation, `TASKLOG.md` final status, and the final report. If a worker needs to make
  product/architecture choices, the delegation was too broad; stop and narrow it.
- **Keep a task log.** Maintain `TASKLOG.md` at the repo root with status entries
  (`doing` / `done` / `blocked`, dated). Update it as you start and finish units of work so
  state survives across sessions.
- **Improve the repo's own tooling as you go.** If a spawned subagent does notably good work
  for a recurring kind of task, persist it as a reusable subagent under `.agents/` when that
  location is writable and supported by the current tooling, and mirror to tool-specific
  locations such as `.claude/agents/` when useful. If you find yourself repeating a multi-step
  procedure, capture it as a repo skill under `.codex/skills/` or the generic skills location
  supported by the current agent runtime. Treat this as part of the job, not an afterthought.

> Note: the plan also describes a *product-level* LLM model tier (cheap/fast vs. reasoning
> vs. writing vs. embedding) used **inside the pipeline** for the news product. That is a
> separate concern from the coding-agent model split above — don't conflate the two.

## Target architecture

pnpm-workspaces monorepo. The hard boundary is: **the frontend talks to the backend only
over HTTP; heavy work lives in the worker, never the API server.** This keeps the backend
swappable (Fastify today; could become Spring Boot / FastAPI / NestJS later) without
touching the dashboard or worker contracts.

```
apps/
  web-dashboard/   Next.js + React + Bootstrap — internal admin UI, approval screen, run visibility
  api-server/      Fastify — REST only; manages briefs/sources/settings, triggers runs, reads status
  worker/          Node + BullMQ — the actual pipeline: collect, dedup, rank, verify, write, render, publish
  astro-site/      Astro Content Collections — public blog; worker writes Markdown/MDX into src/content/briefs
packages/
  core/            domain types, the workflow state machine, scoring logic
  db/              Prisma schema + client (the only package that talks to Postgres)
  llm/             provider-agnostic LlmProvider interface + Gemini/OpenAI/Anthropic adapters
  sources/         source registry + ingestion adapters (RSS / API / HN / scraping)
  rendering/       HTML/CSS carousel templates + Playwright screenshotting
  publishing/      adapters: instagram/ (Graph API), r2/ (Cloudflare), astro/ (file writer)
  config/          shared env/config
```

Key principles that aren't obvious from any single file:

- **Postgres is the source of truth; Redis/BullMQ is execution only** — never store business
  state in Redis.
- **Everything external is behind an adapter** (LLM providers, Instagram, R2, news sources).
  The LLM interface is `generateText` / `generateJson<T>` / `embed`; model names come from
  env vars, default provider is Gemini.
- **The workflow is a persisted, resumable state machine.** A `workflow_run` walks through
  states (`CREATED → COLLECTING → DEDUPLICATING → RANKING → VERIFYING → WRITING → REVIEWING →
  RENDERING → READY_FOR_REVIEW → WAITING_FOR_APPROVAL → PUBLISHING → PUBLISHED`, plus
  `FAILED`/`CANCELLED`). Each step is a `workflow_step` row with its own status, attempts, and
  input/output JSON so runs can fail, retry, and resume.
- **Approval gates publishing.** Instagram publishing happens only after a brief reaches
  `APPROVED`. The blog Markdown may be generated earlier but stays draft until approval.

## Domain logic worth knowing before editing

- **Scoring** is multi-dimensional per story (source_trust / importance / developer_relevance
  / public_interest / novelty / confidence / content_potential, each 0–100). Final score is a
  fixed weighted sum (developer_relevance .25, importance .20, confidence .20,
  content_potential .15, public_interest .10, novelty .10). See plan §8.
- **Verification** assigns one of: `OFFICIAL_CONFIRMED`, `MULTI_SOURCE_CONFIRMED`,
  `COMMUNITY_SIGNAL_ONLY`, `RUMOR`, `OPINION`, `RESEARCH_PREPRINT`, `UNKNOWN`. Only the first
  two may be stated as fact; preprints must be framed as research; community signals are
  "trend" not news; rumors require explicit manual approval. See plan §9 — enforce these when
  writing generation/verification prompts.
- **Source ingestion priority**: official APIs → RSS → public JSON → HTML scraping only when
  necessary. Dedup raw items by `content_hash`. Start with 15–25 curated sources.
- The full data model (10 tables incl. `llm_call` cost/token logging and `publishing_record`)
  and REST API surface are in plan §13–14.

## Verified commands

```bash
# Local infra (Postgres + Redis)
docker compose up -d

# Monorepo (pnpm workspaces)
pnpm install
pnpm -r run typecheck
pnpm --filter @devbrief/web-dashboard run build
pnpm --filter <app-or-package> run dev

# Database (Prisma lives in packages/db)
pnpm db:generate
pnpm db:seed
pnpm --filter @devbrief/db exec dotenv -e ../../.env -- prisma migrate dev --name <migration_name> --schema=./prisma/schema.prisma
pnpm db:studio
```

`.env` is driven by `.env.example` (see plan §16): `DATABASE_URL`, `REDIS_URL`,
`LLM_DEFAULT_PROVIDER`, per-provider API keys + model names, Cloudflare R2 creds, Instagram
tokens, and `ASTRO_CONTENT_DIR`.
