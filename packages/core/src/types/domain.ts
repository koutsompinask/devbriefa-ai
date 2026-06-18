// Domain TS types mirroring DB rows — kept lightweight here,
// full Prisma types come from @devbrief/db.

export interface WorkflowRunSummary {
  id: string;
  type: string;
  status: string;
  current_step: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  error_message: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface WorkflowStepSummary {
  id: string;
  run_id: string;
  step_name: string;
  status: string;
  started_at: Date | null;
  finished_at: Date | null;
  attempts: number;
  output_json: unknown;
  error_message: string | null;
  created_at: Date;
}
