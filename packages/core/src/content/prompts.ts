import type {
  ContentPromptBundle,
  ContentSourceContext,
  ContentStoryContext,
  QualityReviewContext,
  WeeklyBriefWritingContext,
} from './types.js';

function formatDate(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

function formatSources(sources?: ContentSourceContext[] | null): string[] {
  if (!sources || sources.length === 0) {
    return [];
  }

  return [
    'Sources:',
    ...sources.map((source) => {
      const parts = [source.label];
      if (source.publisher) {
        parts.push(`publisher=${source.publisher}`);
      }
      if (source.url) {
        parts.push(`url=${source.url}`);
      }
      return `- ${parts.join(' | ')}`;
    }),
  ];
}

function formatStory(story: ContentStoryContext, index: number): string[] {
  const lines = [
    `Story ${index + 1}:`,
    `News item id: ${story.newsItemId}`,
    `Title: ${story.title}`,
    `Verification status: ${story.verificationStatus}`,
  ];

  if (story.url) {
    lines.push(`URL: ${story.url}`);
  }
  if (story.sourceName) {
    lines.push(`Primary source: ${story.sourceName}`);
  }
  if (story.publishedAt) {
    lines.push(`Published at: ${formatDate(story.publishedAt)}`);
  }
  if (story.summary) {
    lines.push(`Summary: ${story.summary}`);
  }
  if (story.scoringSummary) {
    lines.push(`Scoring summary: ${story.scoringSummary}`);
  }
  if (story.finalScore !== undefined && story.finalScore !== null) {
    lines.push(`Final score: ${story.finalScore}`);
  }
  if (story.verificationReasoning) {
    lines.push(`Verification reasoning: ${story.verificationReasoning}`);
  }

  lines.push(...formatSources(story.sources), '');
  return lines;
}

const verificationFramingRules = [
  'Verification framing rules:',
  '- OFFICIAL_CONFIRMED and MULTI_SOURCE_CONFIRMED may be stated as confirmed facts.',
  '- RESEARCH_PREPRINT must be framed as research, a paper, or early evidence; do not present it as settled fact.',
  '- COMMUNITY_SIGNAL_ONLY may be framed only as a trend, community discussion, or signal; do not call it confirmed news.',
  '- RUMOR must not be presented as confirmed news. If included, explicitly label it as unconfirmed and requiring manual approval.',
  '- OPINION must be attributed as opinion or analysis, not reported as a factual event.',
  '- UNKNOWN must be handled cautiously and should not carry unsupported factual claims.',
] as const;

export function buildWeeklyBriefWritingPrompt(context: WeeklyBriefWritingContext): ContentPromptBundle {
  return {
    system:
      'You write DevBrief AI weekly briefs for software engineers. Return valid JSON only. Stay grounded in the supplied story context and source labels.',
    user: [
      'Generate a structured weekly brief draft for engineers.',
      'The draft must include an Instagram carousel, caption, alt text, Astro Markdown body, story angles, practical takeaways, and sources.',
      'Use a concise, engineer-friendly tone. Prefer concrete developer impact over hype.',
      'Do not invent facts, dates, source names, URLs, quotes, product details, benchmark numbers, or company claims.',
      '',
      ...verificationFramingRules,
      '',
      'Output JSON shape:',
      '- title: string',
      '- slug: lowercase kebab-case string',
      '- summary: short issue summary',
      '- intro: short fun issue intro',
      '- instagram_slides: 1-8 slides, each with position, title, body, optional source_label, optional news_item_id',
      '- instagram_caption: Instagram caption text',
      '- instagram_alt_text: accessibility alt text for the full carousel',
      '- astro_markdown: Markdown body for an Astro post using the plan structure',
      '- stories: one entry per selected story with news_item_id, position, story_angle, why_it_matters, practical_takeaway, and sources',
      '- sources: combined source list with label and optional url/publisher',
      '',
      'Instagram carousel guidance:',
      '- Slide 1 should be the hook.',
      '- News slides should explain what happened and why engineers care.',
      '- Use up to 8 slides total.',
      '- Include a learn-this-next or CTA slide only when it fits the selected stories.',
      '',
      'Astro Markdown guidance:',
      '- Start with an H1 matching the title.',
      '- Include a short intro.',
      '- For each story include What happened, Why engineers should care, and Practical takeaway.',
      '- End with Sources.',
      '',
      context.issueDate ? `Issue date: ${formatDate(context.issueDate)}` : '',
      context.titleHint ? `Title hint: ${context.titleHint}` : '',
      `Audience: ${context.audience ?? 'software engineers and engineering leaders'}`,
      '',
      ...context.stories.flatMap(formatStory),
    ].filter(Boolean).join('\n'),
  };
}

export function buildContentQualityReviewPrompt(context: QualityReviewContext): ContentPromptBundle {
  return {
    system:
      'You review DevBrief AI draft content for factual safety, verification framing, structure, and engineer-friendly style. Return valid JSON only.',
    user: [
      'Review the draft against the supplied verified story context.',
      'Fail the review if the draft invents unsupported facts, overstates verification, omits required source context, exceeds 8 Instagram slides, or frames rumors/preprints/community signals incorrectly.',
      '',
      ...verificationFramingRules,
      '',
      'Return JSON with keys:',
      '- passed: boolean',
      '- issues: array of objects with severity error|warning|note, optional field, message, optional news_item_id',
      '- fact_check_notes: concise notes on claim support and verification framing',
      '- style_notes: concise notes on clarity, structure, and engineer relevance',
      '- revised_summary: optional replacement summary when the current summary needs revision',
      '',
      'Draft JSON:',
      JSON.stringify(context.draft),
      '',
      'Verified story context:',
      ...context.stories.flatMap(formatStory),
    ].join('\n'),
  };
}
