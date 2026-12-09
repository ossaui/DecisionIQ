const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '/api/v1';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      detail = err.detail || JSON.stringify(err);
    } catch {
      detail = (await res.text()) || detail;
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string; version: string }>('/health'),
  getBenchmarks: () => request<any>('/benchmarks'),
  listProjects: () => request<any[]>('/projects'),
  createProject: (body: { name: string; industry: string; description?: string }) =>
    request<any>('/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  listDatasets: (projectId?: string) =>
    request<any[]>(`/datasets${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''}`),
  getDataset: (datasetId: string) => request<any>(`/datasets/${encodeURIComponent(datasetId)}`),
  uploadDataset: async (file: File, projectId: string, industry: string, autoAnalyze = true) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('project_id', projectId);
    fd.append('industry', industry);
    fd.append('auto_analyze', String(autoAnalyze));
    return request<any>('/datasets/upload', { method: 'POST', body: fd });
  },
  loadDemo: (sampleKey: string) => request<any>(`/datasets/demo/${encodeURIComponent(sampleKey)}`, { method: 'POST' }),
  updateIndustry: (datasetId: string, industry: string) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/industry?industry=${encodeURIComponent(industry)}`, {
      method: 'PATCH',
    }),
  analyzeDataset: (datasetId: string, background = false) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/analyze?background=${background}`, { method: 'POST' }),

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
  ) => {
    const qs = new URLSearchParams();
    if (params.version_id) qs.set('version_id', params.version_id);
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    if (params.sort_by) qs.set('sort_by', params.sort_by);
    if (params.sort_dir) qs.set('sort_dir', params.sort_dir);
    if (params.search) qs.set('search', params.search);
    if (params.filter_col) qs.set('filter_col', params.filter_col);
    if (params.filter_val) qs.set('filter_val', params.filter_val);
    return request<any>(`/datasets/${encodeURIComponent(datasetId)}/preview?${qs.toString()}`);
  },
  inspectColumn: (datasetId: string, column: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/columns/${encodeURIComponent(column)}/inspect${
        versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''
      }`,
    ),
  getSemantic: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/semantic${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  saveSemanticOverrides: (datasetId: string, overrides: Record<string, string>) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/semantic/overrides`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ overrides }),
    }),
  getProfiling: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/profiling${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  getStatistics: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/statistics${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  getQuality: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/quality${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  getContract: (datasetId: string) => request<any>(`/datasets/${encodeURIComponent(datasetId)}/contract`),
  saveContract: (datasetId: string, contract: any) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/contract`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contract }),
    }),
  saveRules: (datasetId: string, rule_set: any) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/rules`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rule_set }),
    }),
  getValidation: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/validation${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  addRuleException: (datasetId: string, body: any) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/validation/exceptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getConsistency: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/consistency${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  previewTransform: (datasetId: string, body: { operation: string; columns: string[]; params: any; reason: string }) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/transform/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  applyTransform: (datasetId: string, body: { operation: string; columns: string[]; params: any; reason: string }) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/transform/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  rollbackVersion: (datasetId: string, versionId: string) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/versions/${encodeURIComponent(versionId)}/rollback`, {
      method: 'POST',
    }),
  getDrift: (datasetId: string) => request<any>(`/datasets/${encodeURIComponent(datasetId)}/drift`),
  getRelationships: (datasetId: string, targetColumn?: string, versionId?: string | null) => {
    const qs = new URLSearchParams();
    if (targetColumn) qs.set('target_column', targetColumn);
    if (versionId) qs.set('version_id', versionId);
    return request<any>(`/datasets/${encodeURIComponent(datasetId)}/relationships?${qs.toString()}`);
  },
  getAnomalies: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/anomalies${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  getTemporal: (datasetId: string, dateCol?: string, valCol?: string, freq = 'D') => {
    const qs = new URLSearchParams({ freq });
    if (dateCol) qs.set('date_column', dateCol);
    if (valCol) qs.set('value_column', valCol);
    return request<any>(`/datasets/${encodeURIComponent(datasetId)}/temporal?${qs.toString()}`);
  },
  getBusiness: (datasetId: string, versionId?: string | null) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/business${versionId ? `?version_id=${encodeURIComponent(versionId)}` : ''}`,
    ),
  runDiagnostics: (datasetId: string, body: { metric_column: string; dimension_column?: string; date_column?: string }) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/diagnostics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  checkMLFeasibility: (datasetId: string, targetColumn: string, dateColumn?: string) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/ml/feasibility?target_column=${encodeURIComponent(targetColumn)}${
        dateColumn ? `&date_column=${encodeURIComponent(dateColumn)}` : ''
      }`,
    ),
  trainML: (datasetId: string, body: any) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/ml/train`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  runUnsupervised: (datasetId: string, body: { n_clusters: number; excluded_columns?: string[] }) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/ml/unsupervised`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  listExperiments: (datasetId: string) => request<any[]>(`/datasets/${encodeURIComponent(datasetId)}/ml/experiments`),
  getExplainability: (datasetId: string, rowIndex = 0, sensitiveCol?: string) =>
    request<any>(
      `/datasets/${encodeURIComponent(datasetId)}/ml/explain?row_index=${rowIndex}${
        sensitiveCol ? `&sensitive_column=${encodeURIComponent(sensitiveCol)}` : ''
      }`,
    ),
  runForecast: (datasetId: string, body: { date_column: string; value_column?: string; freq: string; horizon: number }) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/forecast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  simulateDecision: (datasetId: string, body: any) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/decision/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  optimizeDecision: (datasetId: string, body: any) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/decision/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getTrust: (datasetId: string) => request<any>(`/datasets/${encodeURIComponent(datasetId)}/decision/trust`),
  aiQuery: (datasetId: string, question: string) =>
    request<any>(`/datasets/${encodeURIComponent(datasetId)}/ai/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    }),
  exportReport: async (datasetId: string, audience: string, format: string) => {
    const res = await fetch(`${API_BASE}/datasets/${encodeURIComponent(datasetId)}/reports/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audience, format }),
    });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    return res;
  },
  listJobs: () => request<any[]>('/jobs'),
  cancelJob: (jobId: string) => request<any>(`/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }),
};
