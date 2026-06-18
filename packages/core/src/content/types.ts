import { z } from 'zod';

import { verificationStatusSchema, type VerificationStatus } from '../scoring/types.js';

export const briefSourceSchema = z.object({
  label: z.string().trim().min(1).max(160),
  url: z.string().trim().url().optional(),
  publisher: z.string().trim().min(1).max(160).optional(),
}).strict();

export type BriefSource = z.infer<typeof briefSourceSchema>;

export const instagramSlideSchema = z.object({
  position: z.number().int().min(1).max(8),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(500),
  source_label: z.string().trim().min(1).max(160).optional(),
  news_item_id: z.string().trim().min(1).optional(),
}).strict();

export type InstagramSlide = z.infer<typeof instagramSlideSchema>;

export const weeklyBriefStorySchema = z.object({
  news_item_id: z.string().trim().min(1),
  position: z.number().int().min(1),
  story_angle: z.string().trim().min(1).max(240),
  why_it_matters: z.string().trim().min(1).max(1_200),
  practical_takeaway: z.string().trim().min(1).max(1_200),
  sources: z.array(briefSourceSchema).min(1),
}).strict();

export type WeeklyBriefStory = z.infer<typeof weeklyBriefStorySchema>;

export const weeklyBriefDraftSchema = z.object({
  title: z.string().trim().min(1).max(180),
  slug: z.string().trim().min(1).max(220).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  summary: z.string().trim().min(1).max(800),
  intro: z.string().trim().min(1).max(1_200),
  instagram_slides: z.array(instagramSlideSchema).min(1).max(8),
  instagram_caption: z.string().trim().min(1).max(2_200),
  instagram_alt_text: z.string().trim().min(1).max(2_200),
  astro_markdown: z.string().trim().min(1),
  stories: z.array(weeklyBriefStorySchema).min(1).max(8),
  sources: z.array(briefSourceSchema).min(1),
}).strict();

export type WeeklyBriefDraft = z.infer<typeof weeklyBriefDraftSchema>;

export const contentQualityIssueSchema = z.object({
  severity: z.enum(['error', 'warning', 'note']),
  field: z.string().trim().min(1).max(120).optional(),
  message: z.string().trim().min(1).max(1_000),
  news_item_id: z.string().trim().min(1).optional(),
}).strict();

export type ContentQualityIssue = z.infer<typeof contentQualityIssueSchema>;

export const contentQualityReviewSchema = z.object({
  passed: z.boolean(),
  issues: z.array(contentQualityIssueSchema),
  fact_check_notes: z.string().trim().min(1),
  style_notes: z.string().trim().min(1),
  revised_summary: z.string().trim().min(1).max(800).optional(),
}).strict();

export type ContentQualityReview = z.infer<typeof contentQualityReviewSchema>;

export interface ContentSourceContext {
  label: string;
  url?: string;
  publisher?: string;
}

export interface ContentStoryContext {
  newsItemId: string;
  title: string;
  url?: string;
  sourceName?: string;
  publishedAt?: string | Date | null;
  summary?: string | null;
  scoringSummary?: string | null;
  finalScore?: number | null;
  verificationStatus: VerificationStatus;
  verificationReasoning?: string | null;
  sources?: ContentSourceContext[] | null;
}

export interface WeeklyBriefWritingContext {
  issueDate?: string | Date | null;
  titleHint?: string | null;
  audience?: string | null;
  stories: ContentStoryContext[];
}

export interface QualityReviewContext {
  draft: WeeklyBriefDraft;
  stories: ContentStoryContext[];
}

export interface ContentPromptBundle {
  system: string;
  user: string;
}

export type { VerificationStatus };
