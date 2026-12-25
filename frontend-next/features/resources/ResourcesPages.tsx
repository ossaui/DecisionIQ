'use client';
import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { AnalystAnswer } from '@/components/AnalystAnswer';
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
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Array<{ q: string; res: any }>>([]);
  const [loading, setLoading] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState('');
  const requestRef = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => {
    requestRef.current += 1;
    inFlight.current = false;
    setHistory([]);
    setLoading(false);
    setPendingQuestion('');
  }, [activeDatasetId]);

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
    if (!q || inFlight.current) return;
    const request = ++requestRef.current;
    inFlight.current = true;
    setLoading(true);
    setPendingQuestion(q);
    setQuestion('');
    try {
      const res = await api.aiQuery(activeDatasetId, q);
      if (request === requestRef.current) setHistory((prev) => [{ q, res }, ...prev]);
    } catch (err: any) {
      if (request === requestRef.current) { pushToast('error', err.message); setQuestion(q); }
    } finally {
      if (request === requestRef.current) { inFlight.current = false; setLoading(false); setPendingQuestion(''); }
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="pt-2 pb-3">
        <h1 className="diq-hero-title">Your data, <em>in conversation.</em></h1>
        <p className="text-body-md text-light-on-surface-variant mt-4 max-w-2xl">Ask the grounded analyst for evidence from your analytical artifacts, or run read-only DuckDB SQL. When AI is enabled, your question and selected findings may be sent to an external AI provider. Avoid sharing sensitive details.</p>
      </div>
      <section className="diq-card flex flex-col gap-5 max-w-5xl w-full mx-auto">
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); ask(); }}>
          <label className="font-title text-title-md" htmlFor="analyst-question"><span className="material-symbols-outlined text-light-primary mr-2" aria-hidden="true">auto_awesome</span>Ask analyst</label>
          <textarea id="analyst-question" maxLength={4096} value={question} onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }}
            placeholder="What should I investigate in this dataset?"
            rows={3} className="w-full resize-y rounded-xl border border-light-outline-variant bg-light-surface-container-low p-4 text-body-lg" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-body-sm text-light-on-surface-variant">Read-only SQL · Enter to send, Shift+Enter for a new line</span>
            <button type="submit" disabled={loading || !question.trim()} className="diq-btn-primary"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">{loading ? 'hourglass_top' : 'arrow_upward'}</span>{loading ? 'Analyzing…' : 'Ask analyst'}</button>
          </div>
        </form>
        <div className="flex flex-col gap-3">
          <h2 className="font-label text-label-md text-light-on-surface-variant">Suggested questions</h2>
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => <button key={p} type="button" disabled={loading} onClick={() => ask(p)} className="diq-step disabled:opacity-50">{p}<span className="material-symbols-outlined text-[14px]" aria-hidden="true">arrow_outward</span></button>)}
          </div>
        </div>
      </section>
      <section className="flex flex-col gap-gutter-md max-w-5xl w-full mx-auto" aria-live="polite">
        {loading && <article className="diq-card flex flex-col gap-4 diq-page-enter" role="status">
          <h2 className="font-title text-title-md">{pendingQuestion}</h2>
          <div className="flex items-center gap-3 text-body-sm text-light-on-surface-variant"><div className="diq-ai-loading" aria-hidden="true"><i/><i/><i/></div>Retrieving analytical evidence…</div>
          <div className="diq-skeleton h-3 w-full" /><div className="diq-skeleton h-3 w-2/3" />
        </article>}
        {history.map((item, idx) => (
          <article key={idx} className="diq-card flex flex-col gap-gutter-sm diq-page-enter">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-md">{item.q}</span>
              <StatusBadge status="computed" text={item.res.mode} />
            </div>
            <AnalystAnswer answer={item.res.answer} />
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
            {item.res.warnings?.length > 0 && (
              <div className="text-body-sm text-warning border-t border-light-outline-variant/40 pt-2">
                {item.res.warnings.join(' ')}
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
      setTimeout(() => URL.revokeObjectURL(url), 1000);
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
