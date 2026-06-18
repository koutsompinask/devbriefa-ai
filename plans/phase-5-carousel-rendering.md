# Phase 5 — Carousel Rendering

Date: 2026-06-18

Owner-plan source: `devbrief_ai_final_plan.md` §12, §13, §18.

## Goal

Turn the Phase 4 structured Instagram slide copy into local, Instagram-ready PNG carousel assets,
persist those rendered assets, and show them in the dashboard for human review.

## Current repo state

- Phase 4 creates `weekly_brief`, `brief_story`, and `content_asset` rows.
- The `instagram_slides` content asset stores structured slide copy and sources as JSON.
- `RENDERING` currently marks the brief `READY_FOR_REVIEW` without producing images.
- The dashboard shows slide text, caption, alt text, story angles, and quality review.
- `content_asset.status` already supports `ASSETS_RENDERED`; no schema change is expected.

## Scope

### 1. Rendering package

Add `packages/rendering` with:

- typed carousel slide input/output helpers.
- HTML/CSS slide template generation for square Instagram slides.
- Playwright screenshot rendering to PNG.
- local output path helpers that write under a repo-local generated-assets directory.
- a small public API exported as `@devbrief/rendering`.

The renderer should be deterministic and not use AI-generated images. It should render text-only branded
slides with strong readability, stable dimensions, and source labels where provided.

### 2. Worker integration

Replace the Phase 4 `RENDERING` handoff with real rendering:

- load the run's generated brief.
- parse the `instagram_slides` asset.
- render one PNG per slide.
- persist one `content_asset` row per slide with `type = instagram_slide_png`, `platform = instagram`,
  `local_path`, slide metadata, and `ASSETS_RENDERED` status.
- update the original `instagram_slides` asset and the `weekly_brief` to `ASSETS_RENDERED`.
- return rendered file paths in the workflow step output.

### 3. API/dashboard visibility

Serve local rendered assets through the API for dashboard preview:

- add an API route for content-asset files that streams a local PNG only from approved generated asset
  roots.
- include the returned asset ids/paths in existing brief API responses.
- update the run detail page to display rendered slide images when present, while keeping the text slide
  preview as a fallback.

## Out of scope

- Cloudflare R2 upload.
- Public URLs for Instagram.
- Approval, publishing, retries, or regeneration controls.
- Image editing or AI-generated visual assets.
- Schema migrations unless implementation discovers an unavoidable storage gap.

## Acceptance criteria

- `pnpm -r run typecheck` passes.
- `pnpm --filter @devbrief/web-dashboard run build` passes.
- A weekly run reaches `READY_FOR_REVIEW`.
- The run's `RENDERING` step writes PNG files locally and records `instagram_slide_png` assets.
- The generated brief status becomes `ASSETS_RENDERED` before the run is ready for review.
- The dashboard run detail page shows rendered carousel images.

## Delegation plan

- Main agent: plan, worker/API/dashboard integration, command output interpretation, smoke validation,
  task log final status, and final report.
- Worker subagent: implement only the `packages/rendering` package files and package manifest. No worker,
  API, dashboard, schema, or task-log edits; no broad acceptance validation.
