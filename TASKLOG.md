# Task Log

Status legend: `doing` · `done` · `blocked`. Newest first. Convert relative dates to absolute.

## 2026-06-18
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
