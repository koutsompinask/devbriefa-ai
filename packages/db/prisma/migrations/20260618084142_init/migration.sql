-- CreateEnum
CREATE TYPE "WorkflowRunState" AS ENUM ('CREATED', 'COLLECTING', 'DEDUPLICATING', 'RANKING', 'VERIFYING', 'WRITING', 'REVIEWING', 'RENDERING', 'READY_FOR_REVIEW', 'WAITING_FOR_APPROVAL', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StepStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'WAITING_FOR_APPROVAL', 'APPROVED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('OFFICIAL_CONFIRMED', 'MULTI_SOURCE_CONFIRMED', 'COMMUNITY_SIGNAL_ONLY', 'RUMOR', 'OPINION', 'RESEARCH_PREPRINT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT_GENERATED', 'FACT_CHECKED', 'ASSETS_RENDERED', 'READY_FOR_REVIEW', 'APPROVED', 'PUBLISHING', 'PUBLISHED', 'FAILED');

-- CreateTable
CREATE TABLE "source" (
    "id" BIGSERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "categories" JSONB NOT NULL,
    "trust_level" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "source_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "source_slug_key" ON "source"("slug");

-- CreateTable
CREATE TABLE "raw_source_item" (
    "id" BIGSERIAL NOT NULL,
    "source_id" BIGINT NOT NULL,
    "external_id" TEXT,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "author" TEXT,
    "published_at" TIMESTAMP(3),
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "raw_text" TEXT,
    "raw_html" TEXT,
    "metadata_json" JSONB,
    "content_hash" TEXT NOT NULL,

    CONSTRAINT "raw_source_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "news_item" (
    "id" BIGSERIAL NOT NULL,
    "canonical_title" TEXT NOT NULL,
    "canonical_url" TEXT NOT NULL,
    "summary" TEXT,
    "category" TEXT,
    "source_trust_score" DOUBLE PRECISION,
    "importance_score" DOUBLE PRECISION,
    "developer_relevance_score" DOUBLE PRECISION,
    "public_interest_score" DOUBLE PRECISION,
    "novelty_score" DOUBLE PRECISION,
    "confidence_score" DOUBLE PRECISION,
    "content_potential_score" DOUBLE PRECISION,
    "verification_status" "VerificationStatus" NOT NULL DEFAULT 'UNKNOWN',
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT_GENERATED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "news_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "weekly_brief" (
    "id" BIGSERIAL NOT NULL,
    "week_start" TIMESTAMP(3) NOT NULL,
    "week_end" TIMESTAMP(3) NOT NULL,
    "title" TEXT,
    "slug" TEXT,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT_GENERATED',
    "summary" TEXT,
    "instagram_caption" TEXT,
    "astro_markdown_path" TEXT,
    "newsletter_html_path" TEXT,
    "approved_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "instagram_media_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "weekly_brief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brief_story" (
    "id" BIGSERIAL NOT NULL,
    "brief_id" BIGINT NOT NULL,
    "news_item_id" BIGINT NOT NULL,
    "position" INTEGER NOT NULL,
    "story_angle" TEXT,
    "why_it_matters" TEXT,
    "practical_takeaway" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brief_story_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_asset" (
    "id" BIGSERIAL NOT NULL,
    "brief_id" BIGINT NOT NULL,
    "type" TEXT NOT NULL,
    "platform" TEXT,
    "local_path" TEXT,
    "public_url" TEXT,
    "metadata_json" JSONB,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT_GENERATED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "content_asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_run" (
    "id" BIGSERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "status" "WorkflowRunState" NOT NULL DEFAULT 'CREATED',
    "current_step" TEXT,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_step" (
    "id" BIGSERIAL NOT NULL,
    "run_id" BIGINT NOT NULL,
    "step_name" TEXT NOT NULL,
    "status" "StepStatus" NOT NULL DEFAULT 'PENDING',
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "input_json" JSONB,
    "output_json" JSONB,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_step_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "llm_call" (
    "id" BIGSERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "purpose" TEXT,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cost_estimate" DOUBLE PRECISION,
    "latency_ms" INTEGER,
    "status" TEXT NOT NULL,
    "request_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "llm_call_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publishing_record" (
    "id" BIGSERIAL NOT NULL,
    "brief_id" BIGINT NOT NULL,
    "platform" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "external_id" TEXT,
    "published_url" TEXT,
    "request_json" JSONB,
    "response_json" JSONB,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "publishing_record_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "raw_source_item_source_id_idx" ON "raw_source_item"("source_id");

-- CreateIndex
CREATE INDEX "raw_source_item_content_hash_idx" ON "raw_source_item"("content_hash");

-- CreateIndex
CREATE UNIQUE INDEX "weekly_brief_slug_key" ON "weekly_brief"("slug");

-- CreateIndex
CREATE INDEX "brief_story_brief_id_idx" ON "brief_story"("brief_id");

-- CreateIndex
CREATE INDEX "brief_story_news_item_id_idx" ON "brief_story"("news_item_id");

-- CreateIndex
CREATE INDEX "content_asset_brief_id_idx" ON "content_asset"("brief_id");

-- CreateIndex
CREATE INDEX "workflow_step_run_id_idx" ON "workflow_step"("run_id");

-- CreateIndex
CREATE INDEX "llm_call_request_hash_idx" ON "llm_call"("request_hash");

-- CreateIndex
CREATE INDEX "publishing_record_brief_id_idx" ON "publishing_record"("brief_id");

-- AddForeignKey
ALTER TABLE "raw_source_item" ADD CONSTRAINT "raw_source_item_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_story" ADD CONSTRAINT "brief_story_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "weekly_brief"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brief_story" ADD CONSTRAINT "brief_story_news_item_id_fkey" FOREIGN KEY ("news_item_id") REFERENCES "news_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_asset" ADD CONSTRAINT "content_asset_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "weekly_brief"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_step" ADD CONSTRAINT "workflow_step_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "workflow_run"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publishing_record" ADD CONSTRAINT "publishing_record_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "weekly_brief"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
