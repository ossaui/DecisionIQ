'use client';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api/client';
import type { ReportFormat } from '@/types/api';
import { useWorkspace } from '@/providers/workspace';

export const ProjectsPage: React.FC = () => {
  const { projects, datasets, refreshWorkspace, pushToast, setActiveDatasetId, setPage } = useWorkspace();
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('generic');

  const createProj = async () => {
    if (!name.trim()) return;
    try {
      await api.createProject({ name: name.trim(), industry });
      setName('');
      await refreshWorkspace();
      pushToast('success', 'Workspace project created.');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Projects & Workspaces</h1>
        <p className="text-body-md text-light-on-surface-variant">Organize datasets, contracts, experiments, and decisions in persistent workspaces.</p>
      </div>
      <div className="diq-card flex flex-wrap gap-gutter-md items-center">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New project name..." className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm w-64" />
        <select value={industry} onChange={(e) => setIndustry(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          <option value="generic">Generic</option>
          <option value="retail">Retail</option>
          <option value="banking">Banking</option>
          <option value="manufacturing">Manufacturing</option>
        </select>
        <button type="button" onClick={createProj} className="diq-btn-primary">Create Project</button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg">
        {projects.map((p) => {
          const pDs = datasets.filter((d) => d.project_id === p.id);
          return (
            <article key={p.id} className="diq-card flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-md">{p.name}</h2>
                {p.is_demo && <StatusBadge status="warning" text="Demo" />}
              </div>
              <div className="text-body-sm text-light-on-surface-variant">Adapter: {p.industry} · {pDs.length} dataset(s)</div>
              {pDs.map((d) => (
                <button key={d.id} type="button" onClick={() => { setActiveDatasetId(d.id); setPage('overview'); }} className="text-left text-label-md text-light-primary hover:underline font-mono">
                  → {d.name}
                </button>
              ))}
            </article>
          );
        })}
      </div>
    </div>
  );
};

export const AIAnalystPage: React.FC = () => {
  const { activeDatasetId, pushToast, setPage } = useWorkspace();
  const [question, setQuestion] = useState('What are the biggest problems in my dataset?');
  const [history, setHistory] = useState<Array<{ q: string; res: any }>>([]);
  const [loading, setLoading] = useState(false);

  if (!activeDatasetId) return <HonestStateCard title="AI Analyst" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const presets = [
    'What are the biggest problems in my dataset?',
    'Which variables have the strongest relationships?',
    'Which records require investigation?',
    'Is this dataset suitable for machine learning?',
    'Generate an executive summary',
    'SELECT COUNT(*) AS total_rows FROM dataset',
  ];

  const ask = async (qText?: string) => {
    const q = (qText || question).trim();
    if (!q) return;
    setLoading(true);
    try {
      const res = await api.aiQuery(activeDatasetId, q);
      setHistory((prev) => [{ q, res }, ...prev]);
    } catch (err: any) {
      pushToast('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">DecisionIQ Grounded AI Analyst & Read-Only SQL</h1>
        <p className="text-body-md text-light-on-surface-variant">
          Every numerical claim originates from computed analytical artifacts or validated read-only DuckDB SQL (`FROM dataset`). Works 100% offline.
        </p>
      </div>
      <section className="diq-card flex flex-col gap-gutter-md">
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <button key={p} type="button" onClick={() => { setQuestion(p); ask(p); }} className="diq-pill bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant hover:border-light-primary text-label-sm">
              {p}
            </button>
          ))}
        </div>
        <div className="flex gap-gutter-sm">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ask()}
            placeholder="Ask an analytical question or write a SELECT ... FROM dataset query..."
            className="flex-1 px-3 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant text-body-md"
          />
          <button type="button" disabled={loading} onClick={() => ask()} className="diq-btn-primary">
            {loading ? 'Analyzing...' : 'Ask Analyst'}
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-gutter-md">
        {history.map((item, idx) => (
          <article key={idx} className="diq-card flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-md">{item.q}</span>
              <StatusBadge status="computed" text={item.res.mode} />
            </div>
            <pre className="whitespace-pre-wrap font-body text-body-md text-light-on-surface dark:text-dark-on-surface">{item.res.answer}</pre>
            {item.res.sql_executed?.rows && (
              <div className="overflow-x-auto border border-light-outline-variant rounded">
                <table className="w-full text-left font-mono text-mono-sm">
                  <thead className="bg-light-surface-container-low">
                    <tr>{item.res.sql_executed.columns.map((c: string) => <th key={c} className="px-3 py-1.5">{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {item.res.sql_executed.rows.slice(0, 20).map((r: any, rIdx: number) => (
                      <tr key={rIdx} className="border-t border-light-outline-variant/40">
                        {item.res.sql_executed.columns.map((c: string) => <td key={c} className="px-3 py-1.5">{String(r[c] ?? 'Null')}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {item.res.citations?.length > 0 && (
              <div className="text-mono-sm font-mono text-light-on-surface-variant">
                Citations: {JSON.stringify(item.res.citations)}
              </div>
            )}
          </article>
        ))}
      </section>
    </div>
  );
};

export const ReportsPage: React.FC = () => {
  const { activeDatasetId, pushToast, setPage } = useWorkspace();
  const [audience, setAudience] = useState<'executive' | 'data_quality' | 'statistical' | 'ml' | 'decision'>('executive');
  const [previewJson, setPreviewJson] = useState<any>(null);

  if (!activeDatasetId) return <HonestStateCard title="Automated Reports" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const previewReport = async () => {
    try {
      const res = await api.exportReport(activeDatasetId, audience, 'json');
      const data = await res.json();
      setPreviewJson(data);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const downloadFormat = async (fmt: string) => {
    try {
      const res = await api.exportReport(activeDatasetId, audience, fmt as ReportFormat);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `decisioniq_${audience}_report.${fmt}`;
      a.click();
      pushToast('success', `Exported ${audience} report (${fmt.toUpperCase()}).`);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Automated Analytical Reporting & Exports</h1>
        <p className="text-body-md text-light-on-surface-variant">Generate audience-tailored reports populated directly from verified analytical outputs.</p>
      </div>
      <div className="diq-card flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap gap-2">
          {(['executive', 'data_quality', 'statistical', 'ml', 'decision'] as const).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => setAudience(a)}
              className={`diq-pill border capitalize ${audience === a ? 'bg-light-primary text-light-on-primary border-light-primary' : 'bg-light-surface-container-low border-light-outline-variant'}`}
            >
              {a.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={previewReport} className="diq-btn-secondary">Preview</button>
          {['pdf', 'html', 'xlsx', 'csv', 'json'].map((f) => (
            <button key={f} type="button" onClick={() => downloadFormat(f)} className="diq-btn-primary py-1.5 px-3 text-label-md uppercase">
              {f}
            </button>
          ))}
        </div>
      </div>

      {previewJson && (
        <section className="diq-card flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md">{previewJson.title}</h2>
          <div className="font-mono text-mono-sm text-light-on-surface-variant">
            {previewJson.dataset_name} · {previewJson.dimensions.rows.toLocaleString()} rows × {previewJson.dimensions.columns} cols
          </div>
          {previewJson.sections.map((s: any, idx: number) => (
            <div key={idx} className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
              <h3 className="font-title text-title-md text-light-primary mb-2">{s.title}</h3>
              <ul className="list-disc pl-5 space-y-1 text-body-sm">
                {s.items.map((it: string, j: number) => <li key={j}>{it}</li>)}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};

export const BenchmarkPage: React.FC = () => {
  const q = useQuery({ queryKey: ['benchmarks'], queryFn: () => api.getBenchmarks() });
  const data = q.data;
  if (!data) return <div className="diq-card">Loading cross-industry benchmarks...</div>;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Cross-Industry Performance Benchmarks</h1>
        <p className="text-body-md text-light-on-surface-variant">
          Hardware: {data.environment?.processor} · {data.environment?.system_memory_gb} GB RAM · {data.summary?.total_records_processed?.toLocaleString()} total records
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
        {(data.datasets || []).map((d: any) => (
          <article key={d.industry} className="diq-card flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-md capitalize">{d.industry}</h2>
              <StatusBadge status={d.status === 'PASSED' ? 'passed' : 'warning'} text={d.status} />
            </div>
            <div className="font-mono text-mono-md tabular-nums">{d.rows?.toLocaleString()} rows × {d.columns} cols</div>
            <div className="text-body-sm text-light-on-surface-variant font-mono">
              Ingest: {d.ingestion_seconds}s · Profile: {d.profiling_seconds}s · Peak RSS: {d.process_memory?.peak_sampled_rss_mb} MB
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};

export const DocsPage: React.FC = () => (
  <div className="flex flex-col gap-gutter-xl max-w-4xl">
    <div>
      <h1 className="font-headline text-headline-lg">DecisionIQ User Guide & Methodology</h1>
      <p className="text-body-md text-light-on-surface-variant">From Untrusted Data to Trusted Decisions — operational principles and shortcuts.</p>
    </div>
    <section className="diq-card space-y-3 text-body-md">
      <h2 className="font-title text-title-md">Core Analytical Guarantees</h2>
      <ul className="list-disc pl-5 space-y-1.5 text-body-sm">
        <li><strong>Raw Data Preservation:</strong> Uploaded files are hashed and archived read-only; transformations create new versioned Parquet snapshots with rollback.</li>
        <li><strong>Honest States:</strong> Modules mark themselves <em>Not Applicable</em> or <em>Insufficient Data</em> when prerequisites (such as datetime columns or sample sizes) are unmet.</li>
        <li><strong>Contextual Validation:</strong> Business rule alerts distinguish confirmed errors from documented business events (returns, write-offs, bad-debt entries) via auditable exceptions.</li>
        <li><strong>Causal Discipline:</strong> Correlations, segment drivers, and ML feature importances represent statistical associations, never proven causation.</li>
        <li><strong>Keyboard Shortcuts:</strong> Press <kbd className="px-1.5 py-0.5 rounded bg-light-surface-container font-mono text-mono-sm">Ctrl+K</kbd> anywhere to open the Command Palette.</li>
      </ul>
    </section>
  </div>
);
