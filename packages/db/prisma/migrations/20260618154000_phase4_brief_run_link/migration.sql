-- Link each generated weekly brief to the workflow run that produced it.
-- Nullable keeps existing Phase 1-3 data valid; unique preserves one draft per run.
ALTER TABLE "weekly_brief" ADD COLUMN "run_id" BIGINT;

CREATE UNIQUE INDEX "weekly_brief_run_id_key" ON "weekly_brief"("run_id");

ALTER TABLE "weekly_brief"
ADD CONSTRAINT "weekly_brief_run_id_fkey"
FOREIGN KEY ("run_id") REFERENCES "workflow_run"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
