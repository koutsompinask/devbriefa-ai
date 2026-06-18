# Agent Delegation Guidance Update

Date: 2026-06-18

## Goal

Capture the Phase 3 delegation lesson in repo instructions and reusable agent config.

## Changes

- Update `AGENTS.md` so worker/subagent delegation is explicitly narrow, mechanical, and file-owned.
- Clarify that validation, review, architecture, and task-log final status remain with the main agent.
- Update the existing `.claude/agents/plan-implementer.md` so it no longer asks the implementor to verify
  the whole system or update final status.
- Add a generic `.agents/phase-implementor.md` copy for agent runtimes that read `.agents/`.

## Verification

Markdown/config-only change. Verify by reviewing the affected files and checking `git diff --stat`.
