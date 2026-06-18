import { z } from 'zod';

export const SCORE_DIMENSIONS = [
  'source_trust_score',
  'importance_score',
  'developer_relevance_score',
  'public_interest_score',
  'novelty_score',
  'confidence_score',
  'content_potential_score',
] as const;

export type ScoreDimension = (typeof SCORE_DIMENSIONS)[number];

export const FINAL_SCORE_WEIGHTS = {
  developer_relevance_score: 0.25,
  importance_score: 0.2,
  confidence_score: 0.2,
  content_potential_score: 0.15,
  public_interest_score: 0.1,
  novelty_score: 0.1,
} as const;

export const verificationStatuses = [
  'OFFICIAL_CONFIRMED',
  'MULTI_SOURCE_CONFIRMED',
  'COMMUNITY_SIGNAL_ONLY',
  'RUMOR',
  'OPINION',
  'RESEARCH_PREPRINT',
  'UNKNOWN',
] as const;

export type VerificationStatus = (typeof verificationStatuses)[number];

export const verificationStatusSchema = z.enum(verificationStatuses);
export const scoreSchema = z.number().finite().min(0).max(100);

export const storyScoreSchema = z.object({
  source_trust_score: scoreSchema,
  importance_score: scoreSchema,
  developer_relevance_score: scoreSchema,
  public_interest_score: scoreSchema,
  novelty_score: scoreSchema,
  confidence_score: scoreSchema,
  content_potential_score: scoreSchema,
});

export type StoryScores = z.infer<typeof storyScoreSchema>;

export const storyScoringResponseSchema = storyScoreSchema.extend({
  category: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1),
  scoring_reasoning: z.string().trim().min(1),
}).strict();

export type StoryScoringResponse = z.infer<typeof storyScoringResponseSchema>;

export const verificationResponseSchema = z.object({
  verification_status: verificationStatusSchema,
  reasoning: z.string().trim().min(1),
  manual_approval_required: z.boolean().optional(),
}).strict();

export type VerificationResponse = z.infer<typeof verificationResponseSchema>;

export interface StoryContext {
  title: string;
  url?: string;
  sourceName?: string;
  sourceUrl?: string;
  publishedAt?: string | Date | null;
  summary?: string | null;
  rawText?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface StoryCandidate extends StoryContext {
  category?: string | null;
  scores?: Partial<StoryScores> | null;
  finalScore?: number | null;
}

export interface VerificationContext extends StoryCandidate {
  evidence?: string[] | null;
  sourceLabels?: string[] | null;
}

export interface PromptBundle {
  system: string;
  user: string;
}
