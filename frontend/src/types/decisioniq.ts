export type NavPage =
  | 'overview'
  | 'projects'
  | 'datasets'
  | 'explorer'
  | 'quality'
  | 'contracts'
  | 'consistency'
  | 'anomalies'
  | 'drift'
  | 'statistics'
  | 'missing'
  | 'relationships'
  | 'temporal'
  | 'business'
  | 'diagnostics'
  | 'ml_studio'
  | 'forecasting'
  | 'explainability'
  | 'decision_studio'
  | 'decision_trust'
  | 'ai_analyst'
  | 'reports'
  | 'benchmark'
  | 'docs';

export interface ProjectItem {
  id: string;
  name: string;
  industry: string;
  description: string;
  is_demo: boolean;
  created_at: string;
}

export interface DatasetVersion {
  id: string;
  dataset_id: string;
  version_number: number;
  parent_version_id: string | null;
  row_count: number;
  column_count: number;
  schema_fingerprint: string;
  recipe: Array<Record<string, unknown>>;
  notes: string;
  created_at: string;
}

export interface DatasetItem {
  id: string;
  project_id: string;
  name: string;
  industry: string;
  is_demo: boolean;
  active_version_id: string | null;
  row_count: number;
  column_count: number;
  file_hash: string | null;
  created_at: string;
  versions?: DatasetVersion[];
}

export interface JobStatus {
  job_id: string;
  job_type: string;
  status: string;
  stage: string;
  progress: number;
  message: string;
  result?: unknown;
  error?: string | null;
}

export interface ContextDetail {
  title: string;
  subtitle?: string;
  methodology?: string;
  evidence?: string[];
  nextAction?: { label: string; page: NavPage };
  data?: unknown;
}
