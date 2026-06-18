import {
  FINAL_SCORE_WEIGHTS,
  type PromptBundle,
  type StoryCandidate,
  type VerificationContext,
} from './types.js';

function formatContextLines(story: StoryCandidate): string[] {
  const lines = [`Title: ${story.title}`];
  if (story.category) {
    lines.push(`Category: ${story.category}`);
  }
  if (story.url) {
    lines.push(`URL: ${story.url}`);
  }
  if (story.sourceName) {
    lines.push(`Source: ${story.sourceName}`);
  }
  if (story.sourceUrl) {
    lines.push(`Source URL: ${story.sourceUrl}`);
  }
  if (story.publishedAt) {
    lines.push(`Published at: ${story.publishedAt instanceof Date ? story.publishedAt.toISOString() : story.publishedAt}`);
  }
  if (story.summary) {
    lines.push(`Summary: ${story.summary}`);
  }
  if (story.rawText) {
    lines.push(`Raw text: ${story.rawText}`);
  }
  if (story.finalScore !== undefined && story.finalScore !== null) {
    lines.push(`Existing final score: ${story.finalScore}`);
  }
  if (story.scores) {
    lines.push(`Existing scores: ${JSON.stringify(story.scores)}`);
  }
  if (story.metadata && Object.keys(story.metadata).length > 0) {
    lines.push(`Metadata: ${JSON.stringify(story.metadata)}`);
  }
  return lines;
}

export function buildCategoryPrompt(story: StoryCandidate): PromptBundle {
  return {
    system:
      'You classify software and AI news stories for DevBrief AI. Return concise newsroom-style categories only. Do not add commentary.',
    user: [
      'Assign one concise category label, 2-4 words max, that captures the dominant story type.',
      'Prefer labels such as model release, developer tools, platform update, infrastructure, security, open source, research, or business move when they fit.',
      'Return only JSON with keys category and reasoning.',
      '',
      ...formatContextLines(story),
    ].join('\n'),
  };
}

export function buildScoringPrompt(story: StoryCandidate): PromptBundle {
  return {
    system:
      'You score software and AI news for DevBrief AI. Return valid JSON only. Keep scores grounded in the supplied context. Do not invent facts.',
    user: [
      'Score the story independently on a 0-100 scale for each dimension.',
      'Use these final score weights exactly:',
      `- developer_relevance_score: ${FINAL_SCORE_WEIGHTS.developer_relevance_score}`,
      `- importance_score: ${FINAL_SCORE_WEIGHTS.importance_score}`,
      `- confidence_score: ${FINAL_SCORE_WEIGHTS.confidence_score}`,
      `- content_potential_score: ${FINAL_SCORE_WEIGHTS.content_potential_score}`,
      `- public_interest_score: ${FINAL_SCORE_WEIGHTS.public_interest_score}`,
      `- novelty_score: ${FINAL_SCORE_WEIGHTS.novelty_score}`,
      'Also provide a category label, a short summary, and concise scoring reasoning.',
      'Return JSON with keys category, summary, scoring_reasoning, and the seven score fields.',
      '',
      ...formatContextLines(story),
    ].join('\n'),
  };
}

export function buildRankingPrompt(stories: StoryCandidate[], topN = 5): PromptBundle {
  return {
    system:
      'You rank software and AI news for DevBrief AI. Prefer the best mix of relevance, importance, confidence, and carousel potential. Return JSON only.',
    user: [
      `Select and order the top ${topN} stories from the candidate set.`,
      'Prefer stories that are broadly relevant to engineers, sufficiently verified, and compact enough to summarize well.',
      'If stories are close, prefer higher developer relevance, confidence, then importance.',
      'Return JSON with keys top_n and ranked_items. Each ranked item should include the title and a short rationale.',
      '',
      ...stories.flatMap((story, index) => [`Candidate ${index + 1}:`, ...formatContextLines(story), '']),
    ].join('\n'),
  };
}

export function buildVerificationPrompt(story: VerificationContext): PromptBundle {
  return {
    system:
      'You verify software and AI news for DevBrief AI. Return valid JSON only. Do not upgrade uncertain claims into facts.',
    user: [
      'Choose exactly one verification status from:',
      '- OFFICIAL_CONFIRMED',
      '- MULTI_SOURCE_CONFIRMED',
      '- COMMUNITY_SIGNAL_ONLY',
      '- RUMOR',
      '- OPINION',
      '- RESEARCH_PREPRINT',
      '- UNKNOWN',
      '',
      'Publishing rules:',
      '- OFFICIAL_CONFIRMED and MULTI_SOURCE_CONFIRMED can be stated confidently.',
      '- RESEARCH_PREPRINT must be framed as research, not fact.',
      '- COMMUNITY_SIGNAL_ONLY can only be described as a trend or discussion signal.',
      '- RUMOR should not be published unless clearly labeled and approved manually.',
      '',
      'Return JSON with keys verification_status, reasoning, and manual_approval_required.',
      '',
      ...formatContextLines(story),
      story.evidence && story.evidence.length > 0 ? `Evidence:\n- ${story.evidence.join('\n- ')}` : '',
      story.sourceLabels && story.sourceLabels.length > 0 ? `Source labels: ${story.sourceLabels.join(', ')}` : '',
    ].filter(Boolean).join('\n'),
  };
}
