-- Phase 3: persist ranked scoring metadata and source provenance links.

ALTER TABLE "news_item"
ADD COLUMN "final_score" DOUBLE PRECISION,
ADD COLUMN "scoring_reasoning" TEXT;

CREATE TABLE "news_item_source" (
    "id" BIGSERIAL NOT NULL,
    "news_item_id" BIGINT NOT NULL,
    "raw_source_item_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_item_source_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "news_item_source_raw_source_item_id_key"
ON "news_item_source"("raw_source_item_id");

CREATE INDEX "news_item_source_news_item_id_idx"
ON "news_item_source"("news_item_id");

CREATE INDEX "news_item_final_score_idx"
ON "news_item"("final_score");

CREATE INDEX "news_item_verification_status_idx"
ON "news_item"("verification_status");

CREATE INDEX "news_item_status_idx"
ON "news_item"("status");

ALTER TABLE "news_item_source"
ADD CONSTRAINT "news_item_source_news_item_id_fkey"
FOREIGN KEY ("news_item_id") REFERENCES "news_item"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "news_item_source"
ADD CONSTRAINT "news_item_source_raw_source_item_id_fkey"
FOREIGN KEY ("raw_source_item_id") REFERENCES "raw_source_item"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
