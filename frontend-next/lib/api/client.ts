import type {
  AIQueryResult,
  AnomalyReport,
  BenchmarkResponse,
  BusinessReport,
  ColumnInspection,
  ConsistencyReport,
  ContractResponse,
  DatasetItem,
  DatasetVersion,
  DecisionOptimization,
  DecisionSimulation,
  DriftReport,
  ExplainabilityResult,
  ForecastResult,
  JobStatus,
  MLFeasibility,
  MLTrainResult,
  PreviewResponse,
  ProfilingReport,
  ProjectItem,
  QualityReport,
  RelationshipReport,
  ReportAudience,
  ReportFormat,
  SavedView,
  SemanticReport,
  StatisticsReport,
  TemporalReport,
  TransformPreview,
  TrustReport,
  UnsupervisedResult,
  ValidationReport,
} from '@/types/api';

const DEFAULT_API_BASE = process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:8000/api/v1' : '/api/v1';
const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, '');

export type Account = { id: string; email: string };
type AuthResult = { access_token: string; expires_in: number; user: Account };
let accessToken: string | null = null;
export function setAccessToken(token: string | null) { accessToken = token; }

async function authorizedFetch(path: string, init?: RequestInit): Promise<Response> {
  const token = accessToken;
  const headers = new Headers(init?.headers);
  if (token && !['/auth/login', '/auth/register'].includes(path)) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (res.status === 401 && token && token === accessToken && !['/auth/login', '/auth/register'].includes(path)) {
    window.dispatchEvent(new Event('diq-session-expired'));
  }
  return res;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(message: string, status: number, detail: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authorizedFetch(path, init);
  if (!res.ok) {
    const text = await res.text();
    let detail: unknown = text || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.detail ?? parsed;
    } catch {
      // The body is not JSON. Keep the text.
    }
    const message = typeof detail === 'string' ? detail : (detail && typeof detail === 'object' && 'message' in detail ? String(detail.message) : Array.isArray(detail) ? detail.map(e => e.msg).join(' ') : 'The request could not be completed.');
    throw new ApiError(message, res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function jsonInit(method: string, body: unknown, signal?: AbortSignal): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  };
}

function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') qs.set(key, String(value));
  }
  const text = qs.toString();
  return text ? `?${text}` : '';
}

export const api = {
  register: (email: string, password: string) => request<AuthResult>('/auth/register', jsonInit('POST', { email, password })),
  login: (email: string, password: string) => request<AuthResult>('/auth/login', jsonInit('POST', { email, password })),
  me: () => request<Account>('/auth/me'),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  health: (signal?: AbortSignal) => request<{ status: string; version: string }>('/health', { signal }),
  getBenchmarks: (signal?: AbortSignal) => request<BenchmarkResponse>('/benchmarks', { signal }),

  listProjects: (signal?: AbortSignal) => request<ProjectItem[]>('/projects', { signal }),
  createProject: (body: { name: string; industry: string; description?: string }, signal?: AbortSignal) =>
    request<ProjectItem>('/projects', jsonInit('POST', body, signal)),

  listDatasets: (projectId?: string, signal?: AbortSignal) =>
    request<DatasetItem[]>(`/datasets${query({ project_id: projectId })}`, { signal }),
  getDataset: (datasetId: string, signal?: AbortSignal) =>
    request<DatasetItem>(`/datasets/${encodeURIComponent(datasetId)}`, { signal }),
  deleteDataset: (datasetId: string, signal?: AbortSignal) =>
    request<{ deleted: boolean; dataset_id: string }>(`/datasets/${encodeURIComponent(datasetId)}`, {
      method: 'DELETE',
      signal,
    }),
  uploadDataset: async (
    file: File,
    projectId: string,
    industry: string,
    autoAnalyze = true,
    signal?: AbortSignal,
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('project_id', projectId);
    fd.append('industry', industry);
    fd.append('auto_analyze', String(autoAnalyze));
    return request<{ dataset: DatasetItem; metadata: any }>('/datasets/upload', { method: 'POST', body: fd, signal });
  },
  loadDemo: async (sampleKey: string, signal?: AbortSignal) => {
    // Retail analysis can exceed a single proxy request on a small backend instance.
    const result = await request<{ dataset: DatasetItem; demo_mode: boolean; analysis_job?: JobStatus }>(
      `/datasets/demo/${encodeURIComponent(sampleKey)}${query({ background: sampleKey === 'retail' ? true : undefined })}`,
      { method: 'POST', signal },
    );
    let job = result.analysis_job;
    const deadline = Date.now() + 10 * 60 * 1000;
    while (job && (job.status === 'pending' || job.status === 'running')) {
      if (Date.now() > deadline) throw new Error('Analysis is taking longer than expected. Retry the sample to reconnect.');
      await new Promise(resolve => setTimeout(resolve, 1500));
      job = await request<JobStatus>(`/jobs/${encodeURIComponent(job.job_id)}`, { signal });
    }
    if (job && job.status !== 'completed') throw new Error(job.error || job.message || 'Sample analysis did not finish. Retry the sample.');
    return result;
  },
  updateIndustry: (datasetId: string, industry: string, signal?: AbortSignal) =>
    request<{ status: string; dataset_id: string; industry: string }>(
      `/datasets/${encodeURIComponent(datasetId)}/industry${query({ industry })}`,
      { method: 'PATCH', signal },
    ),
  analyzeDataset: (datasetId: string, background = false, signal?: AbortSignal) =>
    request<JobStatus | any>(`/datasets/${encodeURIComponent(datasetId)}/analyze${query({ background })}`, {
      method: 'POST',
      signal,
    }),

  previewDataset: (
    datasetId: string,
    params: {
      version_id?: string | null;
      page?: number;
      page_size?: number;
      sort_by?: string | null;
      sort_dir?: string;
      search?: string;
      filter_col?: string;
      filter_val?: string;
    },
    signal?: AbortSignal,
  ) =>
    request<PreviewResponse>(
      `/datasets/${encodeURIComponent(datasetId)}/preview${query({
        version_id: params.version_id,
        page: params.page,
        page_size: params.page_size,
        sort_by: params.sort_by,
        sort_dir: params.sort_dir,
        search: params.search,
        filter_col: params.filter_col,
        filter_val: params.filter_val,
      })}`,
      { signal },
    ),
  inspectColumn: (datasetId: string, column: string, versionId?: string | null, signal?: AbortSignal) =>
    request<ColumnInspection>(
      `/datasets/${encodeURIComponent(datasetId)}/columns/${encodeURIComponent(column)}/inspect${query({
        version_id: versionId,
      })}`,
      { signal },
    ),
  getSemantic: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<SemanticReport>(
      `/datasets/${encodeURIComponent(datasetId)}/semantic${query({ version_id: versionId })}`,
      { signal },
    ),
  saveSemanticOverrides: (datasetId: string, overrides: Record<string, string>, signal?: AbortSignal) =>
    request<SemanticReport>(
      `/datasets/${encodeURIComponent(datasetId)}/semantic/overrides`,
      jsonInit('PUT', { overrides }, signal),
    ),
  getProfiling: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<ProfilingReport>(
      `/datasets/${encodeURIComponent(datasetId)}/profiling${query({ version_id: versionId })}`,
      { signal },
    ),
  getStatistics: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<StatisticsReport>(
      `/datasets/${encodeURIComponent(datasetId)}/statistics${query({ version_id: versionId })}`,
      { signal },
    ),
  getQuality: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<QualityReport>(
      `/datasets/${encodeURIComponent(datasetId)}/quality${query({ version_id: versionId })}`,
      { signal },
    ),
  getContract: (datasetId: string, signal?: AbortSignal) =>
    request<ContractResponse>(`/datasets/${encodeURIComponent(datasetId)}/contract`, { signal }),
  saveContract: (datasetId: string, contract: any, signal?: AbortSignal) =>
    request<{ status: string; contract: any }>(
      `/datasets/${encodeURIComponent(datasetId)}/contract`,
      jsonInit('PUT', { contract }, signal),
    ),
  saveRules: (datasetId: string, rule_set: any, signal?: AbortSignal) =>
    request<{ status: string; rule_set: any }>(
      `/datasets/${encodeURIComponent(datasetId)}/rules`,
      jsonInit('PUT', { rule_set }, signal),
    ),
  getValidation: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<ValidationReport>(
      `/datasets/${encodeURIComponent(datasetId)}/validation${query({ version_id: versionId })}`,
      { signal },
    ),
  addRuleException: (datasetId: string, body: any, signal?: AbortSignal) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/validation/exceptions`, jsonInit('POST', body, signal)),
  getConsistency: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<ConsistencyReport>(
      `/datasets/${encodeURIComponent(datasetId)}/consistency${query({ version_id: versionId })}`,
      { signal },
    ),
  previewTransform: (
    datasetId: string,
    body: { operation: string; columns: string[]; params: any; reason: string },
    signal?: AbortSignal,
  ) =>
    request<TransformPreview>(
      `/datasets/${encodeURIComponent(datasetId)}/transform/preview`,
      jsonInit('POST', body, signal),
    ),
  applyTransform: (
    datasetId: string,
    body: { operation: string; columns: string[]; params: any; reason: string },
    signal?: AbortSignal,
  ) =>
    request<{ status: string; version: DatasetVersion; summary: any }>(
      `/datasets/${encodeURIComponent(datasetId)}/transform/apply`,
      jsonInit('POST', body, signal),
    ),
  rollbackVersion: (datasetId: string, versionId: string, signal?: AbortSignal) =>
    request<{ status: string; active_version: string }>(
      `/datasets/${encodeURIComponent(datasetId)}/versions/${encodeURIComponent(versionId)}/rollback`,
      { method: 'POST', signal },
    ),
  getDrift: (datasetId: string, signal?: AbortSignal) =>
    request<DriftReport>(`/datasets/${encodeURIComponent(datasetId)}/drift`, { signal }),
  getRelationships: (
    datasetId: string,
    targetColumn?: string,
    versionId?: string | null,
    signal?: AbortSignal,
  ) =>
    request<RelationshipReport>(
      `/datasets/${encodeURIComponent(datasetId)}/relationships${query({
        target_column: targetColumn,
        version_id: versionId,
      })}`,
      { signal },
    ),
  getAnomalies: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<AnomalyReport>(
      `/datasets/${encodeURIComponent(datasetId)}/anomalies${query({ version_id: versionId })}`,
      { signal },
    ),
  getTemporal: (
    datasetId: string,
    dateCol?: string,
    valCol?: string,
    freq = 'D',
    signal?: AbortSignal,
  ) =>
    request<TemporalReport>(
      `/datasets/${encodeURIComponent(datasetId)}/temporal${query({
        date_column: dateCol,
        value_column: valCol,
        freq,
      })}`,
      { signal },
    ),
  getBusiness: (datasetId: string, versionId?: string | null, signal?: AbortSignal) =>
    request<BusinessReport>(
      `/datasets/${encodeURIComponent(datasetId)}/business${query({ version_id: versionId })}`,
      { signal },
    ),
  runDiagnostics: (
    datasetId: string,
    body: { metric_column: string; dimension_column?: string; date_column?: string },
    signal?: AbortSignal,
  ) => request<any>(`/datasets/${encodeURIComponent(datasetId)}/diagnostics`, jsonInit('POST', body, signal)),
  checkMLFeasibility: (
    datasetId: string,
    targetColumn: string,
    dateColumn?: string,
    signal?: AbortSignal,
  ) =>
    request<MLFeasibility>(
      `/datasets/${encodeURIComponent(datasetId)}/ml/feasibility${query({
        target_column: targetColumn,
        date_column: dateColumn,
      })}`,
      { signal },
    ),
  trainML: (datasetId: string, body: any, signal?: AbortSignal) =>
    request<MLTrainResult>(`/datasets/${encodeURIComponent(datasetId)}/ml/train`, jsonInit('POST', body, signal)),
  runUnsupervised: (
    datasetId: string,
    body: { n_clusters: number; excluded_columns?: string[] },
    signal?: AbortSignal,
  ) =>
    request<UnsupervisedResult>(
      `/datasets/${encodeURIComponent(datasetId)}/ml/unsupervised`,
      jsonInit('POST', body, signal),
    ),
  listExperiments: (datasetId: string, signal?: AbortSignal) =>
    request<any[]>(`/datasets/${encodeURIComponent(datasetId)}/ml/experiments`, { signal }),
  getExplainability: (
    datasetId: string,
    rowIndex = 0,
    sensitiveCol?: string,
    signal?: AbortSignal,
  ) =>
    request<ExplainabilityResult>(
      `/datasets/${encodeURIComponent(datasetId)}/ml/explain${query({
        row_index: rowIndex,
        sensitive_column: sensitiveCol,
      })}`,
      { signal },
    ),
  runForecast: (
    datasetId: string,
    body: { date_column: string; value_column?: string; freq: string; horizon: number },
    signal?: AbortSignal,
  ) => request<ForecastResult>(`/datasets/${encodeURIComponent(datasetId)}/forecast`, jsonInit('POST', body, signal)),
  simulateDecision: (datasetId: string, body: any, signal?: AbortSignal) =>
    request<DecisionSimulation>(
      `/datasets/${encodeURIComponent(datasetId)}/decision/simulate`,
      jsonInit('POST', body, signal),
    ),
  optimizeDecision: (datasetId: string, body: any, signal?: AbortSignal) =>
    request<DecisionOptimization>(
      `/datasets/${encodeURIComponent(datasetId)}/decision/optimize`,
      jsonInit('POST', body, signal),
    ),
  getTrust: (datasetId: string, signal?: AbortSignal) =>
    request<TrustReport>(`/datasets/${encodeURIComponent(datasetId)}/decision/trust`, { signal }),
  aiQuery: (datasetId: string, question: string, signal?: AbortSignal) =>
    request<AIQueryResult>(`/datasets/${encodeURIComponent(datasetId)}/ai/query`, jsonInit('POST', { question }, signal)),
  exportReport: async (
    datasetId: string,
    audience: ReportAudience,
    format: ReportFormat,
    signal?: AbortSignal,
  ) => {
    const res = await authorizedFetch(`/datasets/${encodeURIComponent(datasetId)}/reports/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audience, format }),
      signal,
    });
    if (!res.ok) {
      let detail = `Export failed (${res.status})`;
      try {
        const err = await res.json();
        detail = err?.detail || detail;
      } catch {
        // Keep the status message.
      }
      throw new ApiError(typeof detail === 'string' ? detail : JSON.stringify(detail), res.status, detail);
    }
    return res;
  },
  listJobs: (signal?: AbortSignal) => request<JobStatus[]>('/jobs', { signal }),
  getJob: (jobId: string, signal?: AbortSignal) =>
    request<JobStatus>(`/jobs/${encodeURIComponent(jobId)}`, { signal }),
  cancelJob: (jobId: string, signal?: AbortSignal) =>
    request<{ status: string; job_id: string }>(`/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      signal,
    }),
  listViews: (datasetId: string, signal?: AbortSignal) =>
    request<SavedView[]>(`/datasets/${encodeURIComponent(datasetId)}/views`, { signal }),
  saveView: (datasetId: string, body: { name: string; page: string; state: Record<string, unknown> }, signal?: AbortSignal) =>
    request<SavedView>(`/datasets/${encodeURIComponent(datasetId)}/views`, jsonInit('POST', body, signal)),
};
