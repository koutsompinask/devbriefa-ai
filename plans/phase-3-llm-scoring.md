# Phase 3 — LLM Adapters and Scoring

Date: 2026-06-18

Owner-plan source: `devbrief_ai_final_plan.md` §8, §9, §13, §18.

## Goal

Turn collected raw source items into ranked `news_item` rows with category, score dimensions,
final ranking rationale, and verification status. The weekly run should select the top 5 stories
and persist enough reasoning for review and later content generation.

## Current repo state

- Phase 1/2 scaffold is present and verified: Fastify API, worker, Prisma schema, dashboard, source
  collection package, and raw item persistence.
- `COLLECTING` is real; `DEDUPLICATING`, `RANKING`, and `VERIFYING` are still placeholders.
- `news_item` already contains the Phase 3 score columns and `verification_status`, but it lacks a
  direct relation to raw source items and has no persisted final score/reasoning column.
- `llm_call` exists for provider/model/purpose/token/cost/latency/status/request_hash logging.
- The plan’s adapter package `packages/llm` has not been scaffolded yet.

## Scope

### 1. LLM package

Create `packages/llm` with:

- provider-agnostic `LlmProvider` interface:
  - `generateText(request)`
  - `generateJson<T>(request)`
  - `embed(request)` as an interface method, implemented as unsupported where the SDK is not wired yet.
- provider adapters:
  - Gemini (`@google/generative-ai`)
  - OpenAI (`openai`)
  - Anthropic (`@anthropic-ai/sdk`)
- provider factory using `@devbrief/config`.
- deterministic `fallback` provider for local development when no API key is configured.
- JSON parsing/validation helpers based on `zod`.
- LLM call logging helper that writes `llm_call` rows around provider calls.

The fallback provider is intentional: Phase 3 must typecheck and smoke locally without paid keys,
while still exercising the real persisted workflow.

### 2. Core scoring logic

Add score and verification types/utilities to `@devbrief/core`:

- fixed weighted final score per plan §8:
  - developer_relevance .25
  - importance .20
  - confidence .20
  - content_potential .15
  - public_interest .10
  - novelty .10
- score clamping to 0-100.
- shared Zod schemas for story scoring responses and verification responses.
- prompt builders for category/scoring/ranking and verification with plan §9 publishing rules.

### 3. DB schema and migration

Extend schema minimally:

- Add a join model between `news_item` and `raw_source_item` so dedup groups retain provenance.
- Add `final_score` and `scoring_reasoning` to `news_item`.
- Add indexes for ranking/status queries.

This is a Phase 3 migration. Existing Phase 2 rows should survive.

### 4. Worker integration

Replace placeholders for:

- `DEDUPLICATING`
  - Load raw items for the run.
  - Group by normalized canonical URL/title as a first-pass dedup strategy.
  - Create/update one `news_item` per group.
  - Link each raw item to the created news item.
- `RANKING`
  - Score candidate news items using the LLM JSON interface.
  - Persist score dimensions, `final_score`, category, summary, and reasoning.
  - Select and return top 5 by final score.
- `VERIFYING`
  - Verify top 5 with LLM JSON response.
  - Persist `verification_status`.
  - Return counts by verification status and the selected top 5.

Keep later steps as placeholders for Phase 4+.

### 5. API/dashboard visibility

Add enough read surface for Phase 3 verification:

- `GET /api/runs/:id/news-items` returns ranked news items selected/scored for a run.
- Dashboard run detail displays top scored stories, scores, verification status, reasoning, and source labels.

## Out of scope

- Embedding-based semantic clustering.
- Real fact-check web search beyond the collected source context.
- Brief generation, carousel copy, image rendering, approval/publishing.
- Manual regeneration controls.

## Acceptance criteria

- `pnpm install` resolves new SDK dependencies.
- `pnpm db:generate` succeeds after the schema update.
- `pnpm -r typecheck` passes.
- A weekly run with no LLM API keys still reaches `READY_FOR_REVIEW` using fallback scoring.
- The run writes `news_item`, raw item link, `llm_call`, and `workflow_step.output_json` data.
- The dashboard can show the top 5 stories and their scoring/verification details.

## Delegation plan

- Main agent: schema design, workflow integration, review, verification, and any bug fixes.
- Worker subagent: scaffold the `packages/llm` package and core prompt/schema utilities in disjoint files,
  using the fallback provider for local smokeability.
