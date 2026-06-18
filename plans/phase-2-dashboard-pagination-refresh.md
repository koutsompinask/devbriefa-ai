# Phase 2 dashboard pagination and refresh follow-up

## Scope

Remove automatic polling from the Phase 2 dashboard run lists and replace it with explicit
user-driven refresh controls plus server-backed pagination.

## Changes

- Update `GET /api/runs` to accept `page` and `pageSize`, return rows plus pagination metadata.
- Update `GET /api/runs/:id/items` to accept `page` and `pageSize`, return rows plus pagination metadata.
- Remove `setInterval` polling from `/runs` and `/runs/[id]`.
- Add refresh buttons to the workflow runs list and collected run-items list.
- Add previous/next pagination controls and page counts to both lists.

## Verification

- Run the affected TypeScript/build checks for the API server and web dashboard.
