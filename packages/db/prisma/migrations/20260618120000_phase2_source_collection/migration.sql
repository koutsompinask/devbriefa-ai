-- AlterTable: add collected_in_run_id to raw_source_item
ALTER TABLE "raw_source_item" ADD COLUMN "collected_in_run_id" BIGINT;

-- AddForeignKey: raw_source_item.collected_in_run_id -> workflow_run.id
ALTER TABLE "raw_source_item" ADD CONSTRAINT "raw_source_item_collected_in_run_id_fkey" FOREIGN KEY ("collected_in_run_id") REFERENCES "workflow_run"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex: unique constraint on (source_id, content_hash)
CREATE UNIQUE INDEX "raw_source_item_source_id_content_hash_key" ON "raw_source_item"("source_id", "content_hash");

-- CreateIndex: index on collected_in_run_id
CREATE INDEX "raw_source_item_collected_in_run_id_idx" ON "raw_source_item"("collected_in_run_id");
