# DevBrief AI

An autonomous weekly news pipeline for engineers. Collects software/AI news, ranks and verifies stories with LLMs, generates an Instagram carousel and Astro blog post, and publishes after human approval.

## Local dev quickstart

### Prerequisites

- Node.js v22+
- pnpm 11+
- Docker 28+ with Compose v2+

### 1. Start infrastructure

```bash
docker compose up -d
```

This starts Postgres 16 (port 5432) and Redis 7 (port 6379).

### 2. Configure environment

```bash
cp .env.example .env
```

The defaults in `.env.example` match the Docker Compose service credentials. No changes needed for local development — only `DATABASE_URL` and `REDIS_URL` are required to boot.

### 3. Install dependencies

```bash
pnpm install
```

### 4. Run database migrations

```bash
pnpm db:migrate -- --name init
pnpm db:generate
```

### 5. Start all services

```bash
pnpm dev
```

This starts (in parallel):
- **api-server** on http://localhost:3001
- **worker** (BullMQ consumer)
- **web-dashboard** on http://localhost:3000

### 6. Use the dashboard (manual browser click-through)

1. Open http://localhost:3000 in your browser (redirects to `/runs`).
2. Click **"Trigger weekly run"** — a new `workflow_run` row is created with status `CREATED`.
3. The worker picks up the job and processes 7 steps:
   `COLLECTING → DEDUPLICATING → RANKING → VERIFYING → WRITING → REVIEWING → RENDERING`
4. The runs table auto-polls every 2 s — watch the status badge advance.
5. Click **View** on any run to see the step-by-step detail page (polls every 1.5 s).
6. The run ends at `READY_FOR_REVIEW` with 7 `SUCCEEDED` steps.

### Useful commands

```bash
# Database inspection
pnpm db:studio

# Type checking
pnpm typecheck

# Build dashboard
pnpm --filter @devbrief/web-dashboard build
```

## Architecture

See [`CLAUDE.md`](./CLAUDE.md) for the full architecture and working conventions.
