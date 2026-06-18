# DevBrief AI — Final Project Plan

## 1. Project Summary

**DevBrief AI** is a weekly autonomous software and AI news reporter for engineers.

The system collects software, AI, cloud, security, open-source, and developer-tooling news from trusted sources, ranks the most important stories, verifies them, generates a fun engineer-friendly weekly briefing, creates Instagram carousel assets, publishes through the Instagram API after approval, and writes a longer Markdown/HTML post for an Astro website.

The project is intended to be useful both as a real public-facing content product and as a strong portfolio/CV project demonstrating autonomous agents, backend engineering, workflow orchestration, LLM integration, content generation, and publishing automation.

---

## 2. Product Positioning

### Core idea

> A weekly autonomous AI-powered software news studio for engineers.

### Target audience

Engineers, especially junior-to-mid developers who want to stay updated without reading dozens of articles, release notes, Reddit threads, and company blogs.

### Tone

- Fun to read
- Engineer-to-engineer
- Not too formal
- Not too academic
- Practical and understandable
- Technically accurate
- Light personality, but not clickbait

### Example positioning

> “5 AI & Software Updates Engineers Should Know This Week — explained without the corporate fog machine.”

---

## 3. Weekly Output

The system produces **one issue per week**.

Each weekly issue includes:

1. Instagram carousel post
2. Instagram caption
3. Instagram alt text
4. Markdown/MDX blog post for Astro
5. Optional newsletter HTML version
6. Source list
7. Internal fact-check notes
8. Workflow run logs
9. Generated assets and publishing status

---

## 4. Main Workflow

```text
Scheduled weekly run
  ↓
Collect candidate news items
  ↓
Normalize and store raw source items
  ↓
Deduplicate similar stories
  ↓
Classify and score stories
  ↓
Rank top stories with LLM reasoning
  ↓
Verify selected stories against trusted sources
  ↓
Generate weekly brief structure
  ↓
Generate Instagram carousel copy
  ↓
Generate Astro Markdown/MDX post
  ↓
Run final quality/fact/style review
  ↓
Render carousel images using HTML/CSS templates
  ↓
Upload assets to Cloudflare R2
  ↓
Wait for human approval
  ↓
Publish to Instagram through API
  ↓
Save Astro post locally or commit/push later
  ↓
Store publishing result and metrics
```

---

## 5. Architecture Style

### Chosen approach

**Modular architecture with separate frontend, backend, worker, and Astro site.**

The system will not start as microservices, but it will have clear boundaries between applications.

```text
devbrief-ai/
  apps/
    web-dashboard/
    api-server/
    worker/
    astro-site/
  packages/
    core/
    db/
    llm/
    sources/
    rendering/
    publishing/
    config/
  docker-compose.yml
  .env.example
  README.md
```

### Why separate backend?

The backend is separate so it can later be replaced with:

- Spring Boot
- FastAPI
- NestJS
- another backend framework

without rewriting the dashboard or worker contracts.

The frontend talks to the backend only through HTTP APIs. The worker also talks to shared database/queues and can expose internal APIs if needed.

### Architectural principles

- PostgreSQL is the source of truth.
- Redis/BullMQ is for queue execution, not permanent business state.
- LLM providers are behind adapters.
- Instagram, Cloudflare R2, Astro, and news sources are behind adapters.
- Workflow steps are persisted and visible.
- The system can fail, retry, and resume.
- Publishing requires approval in v1.

---

## 6. Technology Stack

### Language

**TypeScript**

Used across frontend, backend, worker, shared packages, LLM adapters, and rendering.

---

### Package manager

**pnpm workspaces**

Reason:

- good monorepo support
- fast installs
- clean dependency management
- common in modern TypeScript projects

---

### Frontend dashboard

**Next.js + React + Bootstrap**

Used for:

- dashboard
- approval screen
- workflow run visibility
- source management
- generated brief preview
- carousel preview
- publish controls

Bootstrap is chosen over Tailwind because the dashboard is an internal admin UI. The goal is fast, clean, functional screens, not custom design work.

Recommended UI dependencies:

- Next.js
- React
- Bootstrap
- React-Bootstrap, optional
- Zod, optional for validation
- React Hook Form, optional for forms

Example dashboard pages:

```text
/dashboard
/runs
/runs/[id]
/briefs
/briefs/[id]
/sources
/settings
```

---

### Backend API

**Separate TypeScript backend service**

Recommended initial framework:

**NestJS or Fastify**

Preferred choice for this project:

**Fastify**

Reason:

- lightweight
- simple
- fast local development
- easy to replace later
- avoids excessive framework structure
- keeps the API boundary clear

Backend responsibilities:

- expose REST APIs to dashboard
- manage briefs
- manage sources
- approve/reject content
- trigger workflow runs
- read workflow status
- expose generated assets and previews
- update settings
- provide health checks

Important: the backend should not contain all workflow execution logic. Heavy work belongs in the worker.

---

### Worker

**Node.js TypeScript worker app**

Responsibilities:

- scheduled weekly workflow execution
- news collection
- deduplication
- LLM ranking and writing
- verification
- carousel rendering
- asset uploads
- publishing calls
- analytics collection later

The worker uses BullMQ to process jobs.

---

### Database

**PostgreSQL in Docker**

Stores:

- raw source items
- normalized news items
- weekly briefs
- generated content assets
- workflow runs
- workflow steps
- source definitions
- LLM calls
- publishing records
- analytics metrics later

---

### Queue

**Redis in Docker**

Used by BullMQ for:

- background jobs
- retries
- delayed jobs
- scheduled weekly runs
- step execution

Redis is not the source of truth.

---

### Workflow engine

**BullMQ + custom workflow state machine**

BullMQ executes jobs.

PostgreSQL stores workflow state.

Recommended workflow statuses:

```text
PENDING
RUNNING
SUCCEEDED
FAILED
SKIPPED
WAITING_FOR_APPROVAL
APPROVED
PUBLISHED
```

Recommended workflow run states:

```text
CREATED
COLLECTING
DEDUPLICATING
RANKING
VERIFYING
WRITING
REVIEWING
RENDERING
READY_FOR_REVIEW
WAITING_FOR_APPROVAL
PUBLISHING
PUBLISHED
FAILED
CANCELLED
```

---

### ORM

**Prisma**

Reason:

- easy TypeScript database access
- type-safe queries
- migrations
- Prisma Studio for local inspection
- fast development
- enough complexity already exists elsewhere

---

### LLM providers

Implement all three adapters from the start:

```text
GeminiLlmAdapter
OpenAiLlmAdapter
AnthropicLlmAdapter
```

Default testing provider:

```text
Gemini
```

Reason:

- Gemini has a useful free/cheap testing path
- good enough for MVP experimentation
- avoids depending on only one paid provider

The system should have a provider-agnostic interface:

```ts
interface LlmProvider {
  generateText(input: GenerateTextRequest): Promise<GenerateTextResult>;
  generateJson<T>(input: GenerateJsonRequest): Promise<T>;
  embed(input: EmbedRequest): Promise<EmbedResult>;
}
```

Model usage strategy:

```text
Cheap/fast model:
- initial filtering
- category classification
- hashtag generation
- title cleanup

Strong reasoning model:
- final ranking
- source verification
- quality review

Writing model:
- carousel text
- caption
- blog post
- newsletter post

Embedding model:
- deduplication
- similarity search
```

The model names should be configurable through environment variables.

Example:

```env
LLM_DEFAULT_PROVIDER=gemini

GEMINI_FAST_MODEL=gemini-flash-model-name
GEMINI_REASONING_MODEL=gemini-pro-model-name
GEMINI_EMBEDDING_MODEL=gemini-embedding-model-name

OPENAI_FAST_MODEL=openai-fast-model-name
OPENAI_REASONING_MODEL=openai-reasoning-model-name
OPENAI_EMBEDDING_MODEL=openai-embedding-model-name

ANTHROPIC_FAST_MODEL=anthropic-fast-model-name
ANTHROPIC_REASONING_MODEL=anthropic-reasoning-model-name
```

---

### Carousel rendering

**HTML/CSS templates + Playwright screenshots**

Do not use AI-generated images in v1.

Reason:

- consistent branding
- predictable output
- readable text
- easier debugging
- lower cost
- better visual control

Flow:

```text
Generate structured slide content
  ↓
Render slide HTML
  ↓
Use Playwright to screenshot each slide
  ↓
Export PNG images
  ↓
Upload images to Cloudflare R2
  ↓
Use R2 public URLs for Instagram publishing
```

Instagram slide templates should use custom CSS, not Bootstrap.

---

### Asset hosting

**Cloudflare R2**

Used for:

- generated carousel PNG images
- preview images
- possibly exported blog assets later

Reason:

- S3-compatible
- cheap
- simple
- good for public URLs required by Instagram API

---

### Instagram publishing

**Instagram Graph API / Instagram Platform API**

Publishing flow:

```text
Upload generated PNGs to R2
  ↓
Create media containers through Instagram API
  ↓
Create carousel container
  ↓
Publish carousel
  ↓
Store returned media ID
```

Important requirement:

- v1 should require manual approval before publishing.
- The system can auto-publish only after the brief has status `APPROVED`.

---

### Blog/website

**Astro + Content Collections**

The agent generates Markdown/MDX files for Astro.

Example output path:

```text
apps/astro-site/src/content/briefs/2026-06-22-weekly-devbrief.md
```

Example frontmatter:

```markdown
---
title: "5 AI & Software Updates Engineers Should Know This Week"
description: "A fun weekly roundup of AI, dev tools, open source, and software engineering news."
pubDate: 2026-06-22
category: "weekly-brief"
tags: ["ai", "software-engineering", "developer-tools"]
instagramPostId: null
sources:
  - title: "Example source title"
    url: "https://example.com"
---
```

V1 behavior:

- write Markdown/MDX locally

V2 behavior:

- auto-commit and push to GitHub
- deploy Astro site through Vercel, Netlify, or Cloudflare Pages

---

## 7. Source Collection Strategy

### Source approach

Use a curated source registry.

Collection priority:

```text
1. Official APIs
2. RSS feeds
3. Public JSON endpoints
4. HTML scraping only when necessary
```

Avoid aggressive scraping.

### V1 source count

Start with 15–25 sources.

### Source categories

#### AI/product news

- OpenAI blog
- Anthropic news
- Google AI / Gemini blog
- Meta AI blog
- Microsoft AI blog

#### Developer tools

- GitHub Blog
- Docker Blog
- JetBrains Blog
- Stack Overflow Blog

#### Cloud/devops/security

- Cloudflare Blog
- AWS News Blog
- Kubernetes Blog
- GitHub Security Blog
- CISA advisories

#### Community/discovery

- Hacker News
- GitHub Trending
- Reddit r/programming
- Reddit r/LocalLLaMA
- arXiv cs.AI / cs.CL

### Source registry example

```ts
export const SOURCES = [
  {
    id: "github-blog",
    name: "GitHub Blog",
    type: "rss",
    url: "https://github.blog/feed/",
    categories: ["developer-tools", "open-source"],
    trustLevel: "high",
    weight: 0.9,
    enabled: true
  },
  {
    id: "hacker-news",
    name: "Hacker News",
    type: "api",
    url: "https://hacker-news.firebaseio.com/v0/topstories.json",
    categories: ["community-signal"],
    trustLevel: "medium",
    weight: 0.6,
    enabled: true
  }
];
```

---

## 8. Scoring Strategy

Each story should be scored independently across multiple dimensions.

Recommended scores:

```text
source_trust_score: 0-100
importance_score: 0-100
developer_relevance_score: 0-100
public_interest_score: 0-100
novelty_score: 0-100
confidence_score: 0-100
content_potential_score: 0-100
```

Suggested final score:

```text
final_score =
  0.25 * developer_relevance_score
+ 0.20 * importance_score
+ 0.20 * confidence_score
+ 0.15 * content_potential_score
+ 0.10 * public_interest_score
+ 0.10 * novelty_score
```

Important distinction:

- a story can be interesting but unverified
- a story can be trustworthy but boring
- a story can be important but too complex for Instagram
- a story can be good for the blog but not for the carousel

---

## 9. Verification Rules

The agent should not publish unsupported claims.

Verification categories:

```text
OFFICIAL_CONFIRMED
MULTI_SOURCE_CONFIRMED
COMMUNITY_SIGNAL_ONLY
RUMOR
OPINION
RESEARCH_PREPRINT
UNKNOWN
```

Publishing rule:

- `OFFICIAL_CONFIRMED` and `MULTI_SOURCE_CONFIRMED` can be stated confidently.
- `RESEARCH_PREPRINT` must be framed as research, not fact.
- `COMMUNITY_SIGNAL_ONLY` can be included only as discussion/trend, not confirmed news.
- `RUMOR` should not be published unless clearly labeled and approved manually.

---

## 10. Instagram Carousel Format

V1 carousel should have up to 8 slides.

Recommended format:

```text
Slide 1 — Hook
"5 AI & Software Updates Engineers Should Know This Week"

Slide 2 — News item 1
What happened + why engineers care

Slide 3 — News item 2
What happened + why engineers care

Slide 4 — News item 3
What happened + why engineers care

Slide 5 — News item 4
What happened + why engineers care

Slide 6 — News item 5
What happened + why engineers care

Slide 7 — Learn this next
One skill/concept/tool worth learning

Slide 8 — CTA
"Save this for your Monday standup brain."
```

Each news slide should contain:

```text
Headline
1-sentence explanation
Why engineers should care
Source label
```

---

## 11. Blog/Newsletter Format

Astro post structure:

```markdown
# 5 AI & Software Updates Engineers Should Know This Week

Short fun intro.

## 1. Story title

### What happened
...

### Why engineers should care
...

### Practical takeaway
...

## 2. Story title
...

## Tiny trend of the week
...

## Learn this next
...

## Sources
...
```

The blog post is the more detailed, source-backed version.

Instagram is the short, snackable version.

---

## 12. Approval and Publishing Flow

### Content status flow

```text
DRAFT_GENERATED
FACT_CHECKED
ASSETS_RENDERED
READY_FOR_REVIEW
APPROVED
PUBLISHING
PUBLISHED
FAILED
```

### Approval rules

- The weekly brief must be reviewed in the dashboard.
- The user can approve, reject, or request regeneration.
- Instagram publishing only happens after approval.
- Blog file generation can happen before approval, but should be marked draft until approved.

---

## 13. Data Model Draft

### `source`

```text
id
name
type
url
categories
trust_level
weight
enabled
created_at
updated_at
```

### `raw_source_item`

```text
id
source_id
external_id
title
url
author
published_at
fetched_at
raw_text
raw_html
metadata_json
content_hash
```

### `news_item`

```text
id
canonical_title
canonical_url
summary
category
source_trust_score
importance_score
developer_relevance_score
public_interest_score
novelty_score
confidence_score
content_potential_score
verification_status
status
created_at
updated_at
```

### `weekly_brief`

```text
id
week_start
week_end
title
slug
status
summary
instagram_caption
astro_markdown_path
newsletter_html_path
approved_at
published_at
instagram_media_id
created_at
updated_at
```

### `brief_story`

```text
id
brief_id
news_item_id
position
story_angle
why_it_matters
practical_takeaway
created_at
```

### `content_asset`

```text
id
brief_id
type
platform
local_path
public_url
metadata_json
status
created_at
updated_at
```

### `workflow_run`

```text
id
type
status
current_step
started_at
finished_at
error_message
created_at
updated_at
```

### `workflow_step`

```text
id
run_id
step_name
status
started_at
finished_at
attempts
input_json
output_json
error_message
created_at
updated_at
```

### `llm_call`

```text
id
provider
model
purpose
input_tokens
output_tokens
cost_estimate
latency_ms
status
request_hash
created_at
```

### `publishing_record`

```text
id
brief_id
platform
status
external_id
published_url
request_json
response_json
error_message
created_at
updated_at
```

---

## 14. API Design Draft

### Briefs

```text
GET    /api/briefs
GET    /api/briefs/:id
POST   /api/briefs/:id/approve
POST   /api/briefs/:id/reject
POST   /api/briefs/:id/regenerate
POST   /api/briefs/:id/publish
```

### Workflow runs

```text
GET    /api/runs
GET    /api/runs/:id
POST   /api/runs/weekly-brief
POST   /api/runs/:id/cancel
POST   /api/runs/:id/retry
```

### Sources

```text
GET    /api/sources
POST   /api/sources
PATCH  /api/sources/:id
POST   /api/sources/:id/test
```

### Settings

```text
GET    /api/settings
PATCH  /api/settings
```

### Assets

```text
GET    /api/assets/:id
GET    /api/briefs/:id/assets
```

---

## 15. Local Development Setup

### Docker Compose services

```text
postgres
redis
```

Optional later:

```text
minio for local S3-compatible testing
```

Initial local services:

```yaml
services:
  postgres:
    image: postgres:16
    environment:
      POSTGRES_USER: devbrief
      POSTGRES_PASSWORD: devbrief
      POSTGRES_DB: devbrief
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

  redis:
    image: redis:7
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data

volumes:
  postgres_data:
  redis_data:
```

---

## 16. Environment Variables

Example `.env.example`:

```env
NODE_ENV=development

DATABASE_URL=postgresql://devbrief:devbrief@localhost:5432/devbrief
REDIS_URL=redis://localhost:6379

LLM_DEFAULT_PROVIDER=gemini

GEMINI_API_KEY=
GEMINI_FAST_MODEL=
GEMINI_REASONING_MODEL=
GEMINI_EMBEDDING_MODEL=

OPENAI_API_KEY=
OPENAI_FAST_MODEL=
OPENAI_REASONING_MODEL=
OPENAI_EMBEDDING_MODEL=

ANTHROPIC_API_KEY=
ANTHROPIC_FAST_MODEL=
ANTHROPIC_REASONING_MODEL=

CLOUDFLARE_R2_ACCOUNT_ID=
CLOUDFLARE_R2_ACCESS_KEY_ID=
CLOUDFLARE_R2_SECRET_ACCESS_KEY=
CLOUDFLARE_R2_BUCKET=
CLOUDFLARE_R2_PUBLIC_BASE_URL=

INSTAGRAM_ACCESS_TOKEN=
INSTAGRAM_BUSINESS_ACCOUNT_ID=

ASTRO_CONTENT_DIR=../astro-site/src/content/briefs
```

---

## 17. Repository Structure

```text
devbrief-ai/
  apps/
    web-dashboard/
      src/
      package.json
    api-server/
      src/
      package.json
    worker/
      src/
      package.json
    astro-site/
      src/
      package.json

  packages/
    core/
      src/
        domain/
        workflow/
        scoring/
        types/
    db/
      prisma/
        schema.prisma
      src/
    llm/
      src/
        providers/
          gemini.provider.ts
          openai.provider.ts
          anthropic.provider.ts
        llm-provider.interface.ts
    sources/
      src/
        adapters/
        source-registry.ts
    rendering/
      src/
        carousel/
        templates/
    publishing/
      src/
        instagram/
        r2/
        astro/
    config/
      src/

  docker-compose.yml
  package.json
  pnpm-workspace.yaml
  .env.example
  README.md
```

---

## 18. Development Phases

### Phase 1 — Foundation

Goal: project runs locally and stores workflow state.

Build:

- pnpm monorepo
- Docker Compose with PostgreSQL and Redis
- Prisma schema and migrations
- Fastify backend skeleton
- Next.js dashboard skeleton
- BullMQ worker skeleton
- shared config package
- source registry structure

Deliverable:

- user can open dashboard
- user can trigger a fake weekly run
- workflow run and steps appear in database/dashboard

---

### Phase 2 — Source collection

Goal: collect real candidate stories.

Build:

- RSS source adapter
- API source adapter
- Hacker News adapter
- GitHub Trending adapter, if feasible
- raw item storage
- content hashing
- duplicate prevention

Deliverable:

- weekly run collects real source items
- dashboard shows collected items

---

### Phase 3 — LLM adapters and scoring

Goal: rank and classify stories.

Build:

- Gemini adapter
- OpenAI adapter
- Anthropic adapter
- structured JSON generation interface
- scoring prompts
- category classification
- ranking step
- verification status step
- LLM call logging

Deliverable:

- weekly run selects top 5 stories
- each story has scores and reasoning

---

### Phase 4 — Content generation

Goal: generate the weekly brief text.

Build:

- Instagram slide copy generator
- caption generator
- alt text generator
- Astro Markdown/MDX generator
- newsletter HTML generator, optional
- final quality review step

Deliverable:

- weekly run generates a full draft brief
- dashboard preview shows the draft

---

### Phase 5 — Carousel rendering

Goal: generate real Instagram-ready images.

Build:

- HTML/CSS slide templates
- Playwright screenshot renderer
- PNG export
- local carousel preview

Deliverable:

- dashboard shows rendered carousel slides

---

### Phase 6 — Asset hosting and publishing

Goal: publish after approval.

Build:

- Cloudflare R2 adapter
- Instagram publisher adapter
- approval button
- publish button
- publishing record storage
- error handling and retries

Deliverable:

- approved weekly issue can be published to Instagram
- generated Astro post is written locally

---

### Phase 7 — Portfolio polish

Goal: make the project impressive and demo-ready.

Build:

- README with architecture diagram
- demo video
- screenshots
- example generated issue
- observability page
- cost/token tracking
- failure/retry examples
- sample generated carousel
- public Astro site

Deliverable:

- project is ready for CV/GitHub/LinkedIn

---

## 19. Portfolio/CV Value

Suggested CV bullet:

> Built DevBrief AI, an autonomous AI-powered software news and publishing pipeline that collects and verifies weekly developer news, ranks stories using LLM reasoning, generates Instagram carousel assets and Astro blog posts, supports human approval, publishes through the Instagram API, and tracks workflow execution with retries, persisted state, and LLM call logging.

Stronger technical version:

> Designed a modular TypeScript monorepo with Next.js, Fastify, BullMQ, PostgreSQL, Redis, Prisma, Playwright, Cloudflare R2, Astro, and multi-provider LLM adapters for Gemini, OpenAI, and Anthropic. Implemented source ingestion, ranking, verification, content generation, asset rendering, approval workflows, and API-based publishing.

---

## 20. Final Locked Decisions

```text
Project:
DevBrief AI

Frequency:
1 weekly issue

Main output:
Instagram carousel

Secondary output:
Astro Markdown/MDX blog post

Publishing:
Instagram API auto-publishing after approval

Tone:
Fun, practical, engineer-friendly, not too formal

Architecture:
Separate frontend, backend, worker, and Astro site

Frontend:
Next.js + React + Bootstrap

Backend:
Separate TypeScript API service, initially Fastify

Worker:
Node.js TypeScript worker

Workflow:
BullMQ + Redis + PostgreSQL-backed custom state machine

Database:
PostgreSQL in Docker

Queue:
Redis in Docker

ORM:
Prisma

Monorepo:
pnpm workspaces

LLM providers:
Gemini, OpenAI, Anthropic adapters from start

Default LLM for testing:
Gemini

Carousel rendering:
HTML/CSS templates + Playwright screenshots

Asset hosting:
Cloudflare R2

Website:
Astro Content Collections

Source strategy:
Curated source registry, RSS/API-first

Approval:
Required before publishing in v1
```
