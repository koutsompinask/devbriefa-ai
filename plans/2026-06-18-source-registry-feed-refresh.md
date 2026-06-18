# Source Registry Feed Refresh

## Goal
Fix the three stale source URLs in `packages/sources/src/source-registry.ts` so the registry only contains resolving endpoints.

## Scope
- Update the broken Anthropic, Meta, and Microsoft source URLs.
- Anthropic may need a type adjustment if no official feed exists; prefer a scrape source over a dead feed.
- Keep source ids, categories, and weights unchanged unless a URL replacement requires it.
- Update `TASKLOG.md` with doing/done status for this task.

## Verification
- Re-check the edited registry file.
- Run a focused typecheck if needed to confirm the package still compiles cleanly.
