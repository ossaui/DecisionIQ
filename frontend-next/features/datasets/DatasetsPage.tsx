'use client';
import React, { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StatusBadge } from '@/components/StatusBadge';
import { api, ApiError } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

export const DatasetsPage: React.FC = () => {
  const { activeDatasetId, activeDataset, datasets, activeProjectId, setActiveDatasetId, refreshWorkspace, pushToast, setPage } =
    useWorkspace();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadIndustry, setUploadIndustry] = useState('generic');
  const personalDatasets = datasets.filter(d => !d.is_demo);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);
  const busy = uploading || demoLoading !== null;
  const [typeFilter, setTypeFilter] = useState<'all' | 'numeric' | 'categorical' | 'datetime'>('all');
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  const semanticQ = useQuery({
    queryKey: ['semantic', activeDatasetId, activeDataset?.active_version_id],
    queryFn: () => api.getSemantic(activeDatasetId!, activeDataset?.active_version_id),
    enabled: !!activeDatasetId,
  });

  const profilingQ = useQuery({
    queryKey: ['profiling', activeDatasetId, activeDataset?.active_version_id],
    queryFn: () => api.getProfiling(activeDatasetId!, activeDataset?.active_version_id),
    enabled: !!activeDatasetId,
  });

  const handleFileUpload = async (file: File) => {
    if (busy) return;
    setDuplicateId(null);
    setUploading(true);
    try {
      const res = await api.uploadDataset(file, activeProjectId, uploadIndustry, true);
      await refreshWorkspace();
      setActiveDatasetId(res.dataset.id);
      pushToast('success', `Ingested & profiled ${res.dataset.name} (${res.dataset.row_count.toLocaleString()} rows).`);
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 409 && err.detail && typeof err.detail === 'object' && 'dataset_id' in err.detail) {
        setDuplicateId(String(err.detail.dataset_id));
      } else pushToast('error', `Upload failed: ${err.message}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
      setUploading(false);
    }
  };

  const handleLoadDemo = async (key: string) => {
    if (busy) return;
    setDemoLoading(key);
    try {
      const res = await api.loadDemo(key);
      await refreshWorkspace();
      setActiveDatasetId(res.dataset.id);
      pushToast('success', `Loaded isolated Demo workspace: ${res.dataset.name}`);
    } catch (err: any) {
      pushToast('error', `Sample loading failed: ${err.message}`);
    } finally {
      setDemoLoading(null);
    }
  };

  const handleDeleteDataset = async (id: string, name: string) => {
    if (!window.confirm(`Permanently remove "${name}" and its analysis history?`)) return;
    try {
      await api.deleteDataset(id);
      if (duplicateId === id) setDuplicateId(null);
      if (activeDatasetId === id) setActiveDatasetId(null);
      await refreshWorkspace();
      pushToast('info', `Deleted dataset: ${name}`);
    } catch (err: any) {
      pushToast('error', `Delete failed: ${err.message}`);
    }
  };

  const handleSaveOverrides = async () => {
    if (!activeDatasetId || activeDataset?.is_demo) return;
    try {
      await api.saveSemanticOverrides(activeDatasetId, overrides);
      await semanticQ.refetch();
      pushToast('success', 'Semantic column overrides persisted.');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const structCols = profilingQ.data?.modules?.structural?.result?.columns || [];
  const semCols = semanticQ.data?.columns || [];
  const semMap = Object.fromEntries(semCols.map((c: any) => [c.column_name, c]));

  const filteredCols = structCols.filter((c: any) => {
    if (typeFilter === 'all') return true;
    if (typeFilter === 'numeric') return ['integer', 'float'].includes(c.detected_type);
    if (typeFilter === 'categorical') return ['categorical', 'text', 'boolean', 'other'].includes(c.detected_type);
    if (typeFilter === 'datetime') return c.detected_type === 'datetime';
    return true;
  });

  return (
    <div className="flex flex-col gap-section">
      {/* Header matching dataset_upload_auto_profiler */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-lg">
        <div>
          <h1 className="font-headline text-headline-lg">Dataset Upload & Auto-Profiler</h1>
          <p className="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Universal ingestion for CSV, multi-sheet Excel, Parquet, JSON, and SQLite with local schema & semantic inference.
          </p>
        </div>
        {activeDatasetId && (
          <button type="button" onClick={() => setPage('explorer')} className="diq-btn-primary">
            <span className="material-symbols-outlined text-[18px]">table_chart</span>
            <span>Open Workbench</span>
          </button>
        )}
      </section>

      {/* Top Bento Row: Dropzone (5 cols) + Active File Health Summary (7 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-stretch">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) handleFileUpload(f);
          }}
          className="lg:col-span-5 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-2 border-dashed border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary rounded-md p-card-pad flex flex-col justify-between gap-gutter-lg transition-colors"
        >
          <div className="flex items-start gap-gutter-lg">
            <div className="w-11 h-11 rounded bg-light-surface-container-low dark:bg-dark-surface-container text-light-primary dark:text-dark-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[24px]">cloud_upload</span>
            </div>
            <div className="flex flex-col gap-1">
              <h2 className="font-title text-title-md">Drop a CSV, Excel, Parquet, JSON, or SQLite file</h2>
              <p className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Raw uploads are hashed (SHA-256) and archived separately; original data is never modified.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant">
            <select
              aria-label="Upload industry adapter"
              value={uploadIndustry}
              onChange={(e) => setUploadIndustry(e.target.value)}
              className="px-2 py-1 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant text-label-md"
            >
              <option value="generic">Generic Adapter</option>
              <option value="retail">Retail Adapter</option>
              <option value="banking">Banking Adapter</option>
              <option value="manufacturing">Manufacturing Adapter</option>
            </select>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.xlsx,.xls,.parquet,.json,.jsonl,.db,.sqlite"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="px-gutter-md py-gutter-xs rounded bg-light-surface-container-low hover:bg-light-surface-container text-light-primary font-label text-label-md"
            >
              {uploading ? 'Ingesting...' : 'Browse Files'}
            </button>
          </div>
        </div>

        <article className="lg:col-span-7 diq-card flex flex-col justify-between gap-gutter-lg">
          <header className="flex items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-md">
              <StatusBadge status={profilingQ.data?.status || (activeDataset ? 'completed' : 'pending')} />
              <h2 className="font-title text-title-md">{activeDataset?.name || 'No Dataset Selected'}</h2>
            </div>
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
              {profilingQ.data?.execution?.total_seconds ? `Profiled in ${profilingQ.data.execution.total_seconds}s` : ''}
            </span>
          </header>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-lg">
            <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">Total Rows</span>
              <span className="font-mono text-mono-lg tabular-nums">{activeDataset ? activeDataset.row_count.toLocaleString() : '—'}</span>
            </div>
            <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">Columns</span>
              <span className="font-mono text-mono-lg tabular-nums">{activeDataset ? activeDataset.column_count : '—'}</span>
            </div>
            <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">Completeness</span>
              <span className="font-mono text-mono-lg text-success tabular-nums">
                {profilingQ.data?.quality_indicators?.completeness_percentage != null
                  ? `${profilingQ.data.quality_indicators.completeness_percentage}%`
                  : '—'}
              </span>
            </div>
            <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface-variant">Duplicate Rows</span>
              <span className="font-mono text-mono-lg tabular-nums">
                {profilingQ.data?.quality_indicators?.duplicate_rows != null
                  ? profilingQ.data.quality_indicators.duplicate_rows.toLocaleString()
                  : '—'}
              </span>
            </div>
          </div>

          {/* Isolated Demo Sample Launchers */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-gutter-sm border-t border-light-outline-variant dark:border-dark-outline-variant">
            <span className="text-label-sm font-label text-light-on-surface-variant">Isolated Sample Workspaces (Demo):</span>
            <div className="flex flex-wrap gap-2">
              {['manufacturing', 'banking', 'retail', 'synthetic'].map((k) => (
                <button key={k} type="button" disabled={busy} onClick={() => handleLoadDemo(k)} className="diq-btn-secondary py-1 px-2.5 text-label-sm" title={k === 'retail' ? 'Supermarket Transactions · 50,783 rows' : undefined}>
                  {demoLoading === k && <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden="true">sync</span>}
                  {demoLoading === k ? 'Loading sample…' : k === 'retail' ? 'Retail · Supermarket' : k.charAt(0).toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </article>
      </section>

      {duplicateId && <section className="diq-card border border-amber-500/40 flex flex-col gap-3" role="alert">
        <h2 className="font-title text-title-md">This dataset is already in your workspace.</h2>
        <p className="text-body-sm text-light-on-surface-variant">Remove the existing copy to upload it again, or continue exploring the saved dataset.</p>
        <div className="flex flex-wrap gap-2"><button className="diq-btn-primary" onClick={() => { setActiveDatasetId(duplicateId); setDuplicateId(null); }}>Open existing dataset</button><button className="diq-btn-secondary" onClick={() => handleDeleteDataset(duplicateId, personalDatasets.find(d => d.id === duplicateId)?.name || 'existing dataset')}>Remove existing dataset</button></div>
      </section>}
      <section className="diq-card flex flex-col gap-gutter-md">
        <div className="flex justify-between items-center"><h2 className="font-title text-title-md">My saved datasets ({personalDatasets.length})</h2><span className="text-label-sm text-light-on-surface-variant flex items-center gap-1"><span className="material-symbols-outlined text-[16px]">lock</span>Private</span></div>
        {personalDatasets.length === 0 ? <p className="text-body-sm text-light-on-surface-variant">Your uploaded datasets will appear here. You can return to them whenever you sign in.</p> :
        <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
          {personalDatasets.map(d => <div key={d.id} className="flex flex-wrap items-center gap-3 justify-between py-3">
            <button className="flex items-center gap-3 min-w-0 text-left" onClick={() => setActiveDatasetId(d.id)}>
              <span className="material-symbols-outlined p-2 rounded-lg bg-light-surface-container dark:bg-dark-surface-container text-light-primary">dataset</span>
              <span className="min-w-0"><span className="block text-body-md font-semibold break-all">{d.name}</span><span className="block text-label-sm text-light-on-surface-variant">{d.row_count.toLocaleString()} rows · {d.column_count} columns{d.id === activeDatasetId ? ' · Active' : ''}</span></span>
            </button>
            <div className="flex gap-2"><button className="diq-btn-secondary" onClick={() => { setActiveDatasetId(d.id); setPage('explorer'); }}>Open</button><button className="diq-btn-secondary text-red-400" aria-label={`Delete ${d.name}`} onClick={() => handleDeleteDataset(d.id, d.name)}><span className="material-symbols-outlined text-[16px]">delete</span>Remove</button></div>
          </div>)}
        </div>}
      </section>

      {/* Schema & Semantic Auto-Profile Table */}
      {structCols.length > 0 && (
        <section className="flex flex-col gap-gutter-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm flex-wrap">
              {(['all', 'numeric', 'categorical', 'datetime'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTypeFilter(f)}
                  className={`diq-pill border ${
                    typeFilter === f
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant border-light-outline-variant'
                  }`}
                >
                  {f === 'all' ? `All Columns (${structCols.length})` : f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
            <button type="button" disabled={activeDataset?.is_demo} onClick={handleSaveOverrides} className="diq-btn-secondary py-1.5 px-3 text-label-md">
              Save Semantic Overrides
            </button>
          </div>

          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-md overflow-x-auto shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant dark:border-dark-outline-variant">
                <tr>
                  <th className="px-gutter-lg py-gutter-md font-label text-label-md text-light-on-surface-variant">Column Name</th>
                  <th className="px-gutter-lg py-gutter-md font-label text-label-md text-light-on-surface-variant">Physical Type</th>
                  <th className="px-gutter-lg py-gutter-md font-label text-label-md text-light-on-surface-variant">Semantic Role (Editable)</th>
                  <th className="px-gutter-lg py-gutter-md font-label text-label-md text-light-on-surface-variant text-right">Confidence</th>
                  <th className="px-gutter-lg py-gutter-md font-label text-label-md text-light-on-surface-variant text-right">Missing %</th>
                  <th className="px-gutter-lg py-gutter-md font-label text-label-md text-light-on-surface-variant text-right">Distinct</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {filteredCols.map((col: any) => {
                  const sem = semMap[col.column_name];
                  const currentRole = overrides[col.column_name] || sem?.effective_semantic_type || 'categorical';
                  return (
                    <tr key={col.column_name} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors">
                      <td className="px-gutter-lg py-gutter-md font-mono text-mono-md">{col.column_name}</td>
                      <td className="px-gutter-lg py-gutter-md">
                        <span className="px-2 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary font-label text-label-md">
                          {col.detected_type} ({col.physical_dtype})
                        </span>
                      </td>
                      <td className="px-gutter-lg py-gutter-md">
                        <select
                          disabled={activeDataset?.is_demo}
                          aria-label={`Semantic role for ${col.column_name}`}
                          value={currentRole}
                          onChange={(e) => setOverrides((prev) => ({ ...prev, [col.column_name]: e.target.value }))}
                          className="px-2 py-1 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant text-label-md"
                        >
                          {[
                            'primary_identifier', 'foreign_key', 'customer_identifier', 'product_identifier', 'transaction_identifier',
                            'datetime', 'monetary', 'quantity', 'numeric_measure', 'ordinal', 'categorical', 'boolean',
                            'geographic', 'sensitive_information', 'potential_target', 'free_text', 'constant',
                          ].map((role) => (
                            <option key={role} value={role}>{role}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-gutter-lg py-gutter-md font-mono text-mono-md text-right tabular-nums">
                        {sem ? `${Math.round(sem.confidence * 100)}%` : '—'}
                      </td>
                      <td className={`px-gutter-lg py-gutter-md font-mono text-mono-md text-right tabular-nums ${col.missing_percentage > 10 ? 'text-warning' : 'text-success'}`}>
                        {col.missing_percentage.toFixed(2)}%
                      </td>
                      <td className="px-gutter-lg py-gutter-md font-mono text-mono-md text-right tabular-nums">
                        {col.unique_count.toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
