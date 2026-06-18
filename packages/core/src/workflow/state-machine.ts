import { WEEKLY_BRIEF_STEPS, TERMINAL_STATE, type WorkflowStepName } from './definition.js';

export type WorkflowRunState =
  | 'CREATED'
  | 'COLLECTING'
  | 'DEDUPLICATING'
  | 'RANKING'
  | 'VERIFYING'
  | 'WRITING'
  | 'REVIEWING'
  | 'RENDERING'
  | 'READY_FOR_REVIEW'
  | 'WAITING_FOR_APPROVAL'
  | 'PUBLISHING'
  | 'PUBLISHED'
  | 'FAILED'
  | 'CANCELLED';

const TERMINAL_STATES: WorkflowRunState[] = [
  'READY_FOR_REVIEW',
  'WAITING_FOR_APPROVAL',
  'PUBLISHED',
  'FAILED',
  'CANCELLED',
];

/**
 * Returns the next WorkflowRunState after the given step completes, or
 * READY_FOR_REVIEW if the step was the last one.
 */
export function nextState(currentStep: WorkflowStepName): WorkflowRunState {
  const index = WEEKLY_BRIEF_STEPS.findIndex((s) => s.name === currentStep);
  if (index === -1) {
    throw new Error(`Unknown step: ${currentStep}`);
  }
  const nextStep = WEEKLY_BRIEF_STEPS[index + 1];
  if (!nextStep) {
    return TERMINAL_STATE;
  }
  return nextStep.name as WorkflowRunState;
}

/**
 * Returns true if the run has reached a terminal state and should not advance.
 */
export function isTerminal(state: WorkflowRunState): boolean {
  return TERMINAL_STATES.includes(state);
}
