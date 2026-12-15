/**
 * Typed contracts for the FastAPI surface.
 *
 * The analytical engines return nested dictionaries that change with the dataset.
 * Those payloads keep an index signature so pages can read engine-specific fields.
 * Core CRUD shapes are typed explicitly.
 */

export interface ProjectItem {
  id: string;
  name: string;
  industry: string;
  description: string;
  is_demo: boolean;
  created_at: string;
  [key: string]: any;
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
  [key: string]: any;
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
  [key: string]: any;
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
  [key: string]: any;
}

export interface PreviewResponse {
  total_rows: number;
  filtered_rows: number;
  page: number;
  page_size: number;
  total_pages: number;
  columns: string[];
  dtypes: Record<string, string>;
  rows: Array<Record<string, any>>;
  [key: string]: any;
}

export interface ColumnInspection {
  column_name: string;
  physical_dtype: string;
  row_count: number;
  missing_count: number;
  missing_pct: number;
  unique_count: number;
  semantic: any;
  quantiles: Record<string, number | null>;
  distribution: Array<{ bin: string; count: number }> | null;
  sample_values: any[];
  [key: string]: any;
}

export interface QualityDimension {
  dimension: string;
  score: number | null;
  measurement_type?: string;
  [key: string]: any;
}

export interface QualityReport {
  dimensions?: QualityDimension[];
  overall_measured_quality_score?: number | null;
  quality_grade?: string;
  measured_dimensions_count?: number;
  [key: string]: any;
}

export interface BusinessReport {
  kpis?: any[];
  [key: string]: any;
}

export interface ValidationReport {
  schema?: any;
  constraints?: any;
  business_rules?: any;
  [key: string]: any;
}

export interface AnomalyReport {
  status?: string;
  method_comparison?: any;
  multivariate?: any;
  [key: string]: any;
}

export interface TrustReport {
  recommendation_stability_score?: number | null;
  trust_status?: string;
  [key: string]: any;
}

export interface SemanticReport {
  columns?: any[];
  [key: string]: any;
}

export interface ProfilingReport {
  modules?: any;
  [key: string]: any;
}

export interface StatisticsReport {
  [key: string]: any;
}

export interface RelationshipReport {
  [key: string]: any;
}

export interface TemporalReport {
  [key: string]: any;
}

export interface DriftReport {
  status?: string;
  [key: string]: any;
}

export interface ContractResponse {
  contract?: any;
  rule_set?: any;
  [key: string]: any;
}

export interface ConsistencyReport {
  [key: string]: any;
}

export interface TransformPreview {
  reversible?: boolean;
  [key: string]: any;
}

export interface ForecastResult {
  status?: string;
  [key: string]: any;
}

export interface DecisionSimulation {
  [key: string]: any;
}

export interface DecisionOptimization {
  [key: string]: any;
}

export interface AIQueryResult {
  answer: string;
  mode: string;
  citations: any[];
  sql_executed: string;
  warnings: string[];
  [key: string]: any;
}

export interface BenchmarkResponse {
  status?: string;
  datasets?: any[];
  [key: string]: any;
}

export interface MLFeasibility {
  status?: string;
  [key: string]: any;
}

export interface MLTrainResult {
  [key: string]: any;
}

export interface UnsupervisedResult {
  [key: string]: any;
}

export interface ExplainabilityResult {
  status?: string;
  [key: string]: any;
}

export interface SavedView {
  id: string;
  name: string;
  page: string;
  state: Record<string, unknown>;
  [key: string]: any;
}

export type ReportFormat = 'pdf' | 'html' | 'xlsx' | 'csv' | 'json';
export type ReportAudience = 'executive' | 'analyst' | 'technical' | string;
