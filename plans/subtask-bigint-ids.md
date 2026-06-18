# Subtask Plan — Bigint, Sequence-Backed IDs

Goal: convert all database entity primary keys and foreign keys from text/CUID IDs to PostgreSQL `BIGINT` identity/sequence IDs, with Prisma models regenerated to `BigInt`.

Scope:
- Update `packages/db/prisma/schema.prisma` so every entity PK/FK uses `BigInt` and `@default(autoincrement())`.
- Rewrite the existing SQL migrations so a wiped database is created with bigint identity columns and matching foreign keys.
- Regenerate the Prisma client and fix any compile-time code that now needs to treat IDs as `bigint` or serialize them explicitly.
- Keep changes narrow and avoid touching unrelated work in the current branch.

Acceptance:
- Prisma schema validates and client generation succeeds.
- Typecheck/build still pass for the touched packages.
- New database starts with sequence-backed bigint IDs for all entities.
