// The ordered list of workflow steps for the weekly-brief pipeline.
// Each step maps to a WorkflowRunState and a workflow_step row.

export type WorkflowStepName =
  | 'COLLECTING'
  | 'DEDUPLICATING'
  | 'RANKING'
  | 'VERIFYING'
  | 'WRITING'
  | 'REVIEWING'
  | 'RENDERING';

export interface WorkflowStepDefinition {
  name: WorkflowStepName;
  displayName: string;
  description: string;
}

export const WEEKLY_BRIEF_STEPS: WorkflowStepDefinition[] = [
  {
    name: 'COLLECTING',
    displayName: 'Collecting',
    description: 'Fetch candidate news items from all enabled sources.',
  },
  {
    name: 'DEDUPLICATING',
    displayName: 'Deduplicating',
    description: 'Remove duplicate and near-duplicate items by content hash and embedding.',
  },
  {
    name: 'RANKING',
    displayName: 'Ranking',
    description: 'Score and rank stories using LLM reasoning.',
  },
  {
    name: 'VERIFYING',
    displayName: 'Verifying',
    description: 'Verify top stories against trusted sources.',
  },
  {
    name: 'WRITING',
    displayName: 'Writing',
    description: 'Generate Instagram carousel copy, caption, and Astro blog post.',
  },
  {
    name: 'REVIEWING',
    displayName: 'Reviewing',
    description: 'Run final quality, fact, and style review.',
  },
  {
    name: 'RENDERING',
    displayName: 'Rendering',
    description: 'Render carousel slides using HTML/CSS templates and Playwright.',
  },
];

export const TERMINAL_STATE = 'READY_FOR_REVIEW' as const;
