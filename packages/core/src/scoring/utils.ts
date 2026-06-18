import { FINAL_SCORE_WEIGHTS, type StoryScores } from './types.js';

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

export function roundScore(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function normalizeScores(scores: Partial<StoryScores>): StoryScores {
  return {
    source_trust_score: clampScore(scores.source_trust_score ?? 0),
    importance_score: clampScore(scores.importance_score ?? 0),
    developer_relevance_score: clampScore(scores.developer_relevance_score ?? 0),
    public_interest_score: clampScore(scores.public_interest_score ?? 0),
    novelty_score: clampScore(scores.novelty_score ?? 0),
    confidence_score: clampScore(scores.confidence_score ?? 0),
    content_potential_score: clampScore(scores.content_potential_score ?? 0),
  };
}

export function calculateFinalScore(scores: Partial<StoryScores>): number {
  const normalized = normalizeScores(scores);
  const weighted =
    normalized.developer_relevance_score * FINAL_SCORE_WEIGHTS.developer_relevance_score +
    normalized.importance_score * FINAL_SCORE_WEIGHTS.importance_score +
    normalized.confidence_score * FINAL_SCORE_WEIGHTS.confidence_score +
    normalized.content_potential_score * FINAL_SCORE_WEIGHTS.content_potential_score +
    normalized.public_interest_score * FINAL_SCORE_WEIGHTS.public_interest_score +
    normalized.novelty_score * FINAL_SCORE_WEIGHTS.novelty_score;

  return clampScore(roundScore(weighted));
}

export function formatScore(value: number): string {
  return clampScore(roundScore(value)).toFixed(2);
}
