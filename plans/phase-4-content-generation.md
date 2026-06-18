# Phase 4 — Content Generation

Date: 2026-06-18

Owner-plan source: `devbrief_ai_final_plan.md` §10, §11, §12, §13, §14, §18.

## Goal

Generate a complete draft weekly brief from the verified top stories: Instagram carousel copy,
caption, alt text, Astro Markdown/MDX, and final quality-review notes. The weekly run should persist
the draft in the existing content tables and expose it in the dashboard for human review.

## Current repo state

- Phase 3 is verified: collection, deduplication, scoring, verification, and top-story visibility work.
- `weekly_brief`, `brief_story`, and `content_asset` already exist in the Prisma schema.
- `WRITING`, `REVIEWING`, and `RENDERING` are still placeholder worker steps.
- The API exposes run details, collected items, and scored news items, but not generated briefs.
- The dashboard run detail page has Phase 3 scoring visibility, but no draft content preview.

## Scope

### 1. Core content schemas and prompt builders

Add `@devbrief/core` content-generation helpers:

- structured weekly-brief draft schema:
  - title, summary, issue intro
  - up to 8 Instagram slides
  - Instagram caption
  - Instagram alt text
  - Astro Markdown body
  - story entries with angle, why-it-matters, and practical takeaway
  - source list
- quality-review schema with pass/fail, issue list, and revised summary/notes.
- prompt builders for writing and final review that enforce verification framing:
  - `OFFICIAL_CONFIRMED` and `MULTI_SOURCE_CONFIRMED` can be stated as fact.
  - `RESEARCH_PREPRINT` is framed as research.
  - `COMMUNITY_SIGNAL_ONLY` is framed as a trend/discussion.
  - `RUMOR` cannot be presented as confirmed news.

### 2. Worker integration

Replace placeholders for:

- `WRITING`
  - load the top verified stories for the run.
  - create or update one `weekly_brief` for the current weekly window.
  - persist `brief_story` rows in rank order.
  - store carousel JSON and alt text as `content_asset` rows.
  - write an Astro Markdown draft file locally when `ASTRO_CONTENT_DIR` is configured; otherwise store
    the generated markdown in a local repository path under `apps/astro-site/src/content/briefs`.
  - update the workflow step output with brief id, story count, slide count, and markdown path.
- `REVIEWING`
  - run a structured quality review over the generated draft.
  - persist review JSON as a `content_asset`.
  - update the brief status to `FACT_CHECKED` when review passes; leave it `DRAFT_GENERATED` and record
    issues when it fails.
- `RENDERING`
  - remain a non-rendering Phase 5 handoff step that marks the draft ready for review, without producing
    PNGs.

### 3. API/dashboard visibility

Add:

- `GET /api/runs/:id/brief` for the generated draft brief tied to the run's stories.
- `GET /api/briefs` and `GET /api/briefs/:id` as basic read APIs for Phase 4.
- Run detail dashboard preview for title, summary, slides, caption, alt text, Astro path, story angles,
  and quality-review notes.

## Out of scope

- Newsletter HTML generation, unless it falls out for free.
- Playwright screenshot rendering and PNG assets.
- R2 uploads.
- Approve/reject/regenerate/publish actions.
- Manual editing UI.
- Real web-search fact checking beyond source context already collected.

## Acceptance criteria

- `pnpm -r run typecheck` passes.
- `pnpm --filter @devbrief/web-dashboard run build` passes.
- A weekly run with the fallback LLM provider reaches `READY_FOR_REVIEW`.
- The run creates a `weekly_brief`, `brief_story` rows, carousel/alt/review `content_asset` rows, and an
  Astro Markdown draft path.
- `GET /api/runs/:id/brief` returns the draft with stories and assets.
- The dashboard run detail page previews the draft.

## Delegation plan

- Main agent: plan, workflow integration decisions, API contract, review, smoke verification,
  `TASKLOG.md` final status.
- Worker subagent: implement only the core content schemas/prompt builders in `packages/core/src/content/**`
  and export them from the core package. No schema changes, worker edits, API edits, dashboard edits,
  broad validation, or final status updates.
