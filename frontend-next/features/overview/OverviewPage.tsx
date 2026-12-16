'use client';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { HorizontalBarChart } from '@/components/visualizations/statistical/HorizontalBarChart';
import { adaptQualityBars } from '@/lib/visualizations/adapters';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';
import { NavPage } from '@/types/decisioniq';

const PIPELINE_STEPS: Array<{ label: string; page: NavPage; icon: string }> = [
  { label: '1. Upload', page: 'datasets', icon: 'upload_file' },
  { label: '2. Understand', page: 'explorer', icon: 'search' },
  { label: '3. Validate', page: 'contracts', icon: 'gavel' },
  { label: '4. Analyze', page: 'statistics', icon: 'bar_chart' },
  { label: '5. Predict', page: 'ml_studio', icon: 'model_training' },
  { label: '6. Decide', page: 'decision_studio', icon: 'tune' },
  { label: '7. Report', page: 'reports', icon: 'description' },
];

export const OverviewPage: React.FC = () => {
  const { activeDatasetId, activeDataset, activeVersionId, setPage, setActiveDatasetId, refreshWorkspace, pushToast, setContextDetail, setContextOpen } =
    useWorkspace();

  const qualityQ = useQuery({
    queryKey: ['quality', activeDatasetId, activeVersionId],
    queryFn: ({ signal }) => api.getQuality(activeDatasetId!, activeVersionId, signal),
    enabled: !!activeDatasetId,
  });

  const businessQ = useQuery({
    queryKey: ['business', activeDatasetId, activeVersionId],
    queryFn: ({ signal }) => api.getBusiness(activeDatasetId!, activeVersionId, signal),
    enabled: !!activeDatasetId,
  });

  const validationQ = useQuery({
    queryKey: ['validation', activeDatasetId, activeVersionId],
    queryFn: ({ signal }) => api.getValidation(activeDatasetId!, activeVersionId, signal),
    enabled: !!activeDatasetId,
  });

  const anomaliesQ = useQuery({
    queryKey: ['anomalies', activeDatasetId, activeVersionId],
    queryFn: ({ signal }) => api.getAnomalies(activeDatasetId!, activeVersionId, signal),
    enabled: !!activeDatasetId,
  });

  const trustQ = useQuery({
    queryKey: ['trust', activeDatasetId, activeVersionId],
    queryFn: ({ signal }) => api.getTrust(activeDatasetId!, signal),
    enabled: !!activeDatasetId,
  });

  const experimentsQ = useQuery({
    queryKey: ['experiments', activeDatasetId],
    queryFn: ({ signal }) => api.listExperiments(activeDatasetId!, signal),
    enabled: !!activeDatasetId,
  });

  const launchDemo = async (sampleKey: string) => {
    try {
      pushToast('info', `Loading ${sampleKey} demo workspace...`);
      const res = await api.loadDemo(sampleKey);
      await refreshWorkspace();
      setActiveDatasetId(res.dataset.id);
      pushToast('success', `Loaded ${res.dataset.name}`);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  if (!activeDatasetId || !activeDataset) {
    return (
      <div className="flex flex-col gap-section">
        <section className="flex flex-col gap-gutter-xs">
          <span className="diq-pill bg-success-container text-on-success-container w-fit">From Untrusted Data to Trusted Decisions</span>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            DecisionIQ Intelligence Workspace
          </h1>
          <p className="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
            Upload a real CSV, Excel, Parquet, JSON, or SQLite dataset, or launch one of the isolated sample workspaces below to explore end-to-end intelligence.
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-gutter-xl">
          {[
            { key: 'manufacturing', title: 'Manufacturing (AI4I)', desc: '10,000 telemetry rows · Predictive maintenance, sensor consistency & failure diagnostics', icon: 'precision_manufacturing' },
            { key: 'banking', title: 'Banking (Term Deposits)', desc: '45,211 campaign rows · Risk indicators, churn/conversion ML & explainability', icon: 'account_balance' },
            { key: 'retail', title: 'Retail (Online Retail II)', desc: '525,461 invoice lines · Contextual return/adjustment validation & revenue decisions', icon: 'shopping_cart' },
          ].map((demo) => (
            <article key={demo.key} className="diq-card flex flex-col justify-between gap-gutter-lg">
              <div className="flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between">
                  <span className="material-symbols-outlined text-[24px] text-light-primary dark:text-dark-primary">{demo.icon}</span>
                  <span className="diq-pill bg-warning-container text-on-warning-container">Demo Mode</span>
                </div>
                <h2 className="font-title text-title-md">{demo.title}</h2>
                <p className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{demo.desc}</p>
              </div>
              <button type="button" onClick={() => launchDemo(demo.key)} className="diq-btn-primary w-full">
                Launch {demo.key.charAt(0).toUpperCase() + demo.key.slice(1)} Demo
              </button>
            </article>
          ))}
        </section>
      </div>
    );
  }

  const quality = qualityQ.data;
  const business = businessQ.data;
  const validation = validationQ.data;
  const anomalies = anomaliesQ.data;
  const trust = trustQ.data;
  const experiments = experimentsQ.data || [];

  const dims = (quality?.dimensions || []).filter((d: any) => d.score !== null);
  let qualityChart: { data: ReturnType<typeof adaptQualityBars> | null; error: string | null } = { data: null, error: null };
  if (quality && dims.length > 0) {
    try {
      qualityChart = { data: adaptQualityBars(quality), error: null };
    } catch (error) {
      qualityChart = { data: null, error: error instanceof Error ? error.message : 'Quality data could not be read.' };
    }
  }

  const kpis = (business?.kpis || []).filter((k: any) => k.status === 'computed').slice(0, 4);
  const topAnomalies = anomalies?.multivariate?.anomalies?.slice(0, 3) || [];
  const valIssues = validation?.business_rules?.issues || [];

  return (
    <div className="flex flex-col gap-gutter-xl">
      {/* Header + Workflow Progression Strip */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Executive Intelligence Overview
          </h1>
          <p className="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {activeDataset.name} · {activeDataset.row_count.toLocaleString()} rows × {activeDataset.column_count} cols · Adapter: {activeDataset.industry}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PIPELINE_STEPS.map((st) => (
            <button
              key={st.page}
              type="button"
              onClick={() => setPage(st.page)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary text-label-sm font-label"
            >
              <span className="material-symbols-outlined text-[14px] text-light-primary dark:text-dark-primary">{st.icon}</span>
              {st.label}
            </button>
          ))}
        </div>
      </section>

      {/* Top 4-Card Compact KPI Strip (DecisionIQ Precision layout) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-xl">
        <article
          onClick={() => setPage('quality')}
          className="diq-card cursor-pointer hover:border-light-primary flex flex-col justify-between gap-gutter-sm"
        >
          <span className="font-label text-label-md text-light-on-surface-variant">Measured Data Quality</span>
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="font-headline text-headline-lg tabular-nums">
              {quality?.overall_measured_quality_score != null ? `${quality.overall_measured_quality_score}%` : '—'}
            </span>
            <StatusBadge status={(quality?.overall_measured_quality_score ?? 0) >= 85 ? 'passed' : 'warning'} text={`Grade ${quality?.quality_grade || 'N/A'}`} />
          </div>
          <span className="text-body-sm text-light-on-surface-variant tabular-nums">
            {quality?.measured_dimensions_count || 0} measured dimensions
          </span>
        </article>

        <article
          onClick={() => setPage('contracts')}
          className="diq-card cursor-pointer hover:border-light-primary flex flex-col justify-between gap-gutter-sm"
        >
          <span className="font-label text-label-md text-light-on-surface-variant">Business Rule Flags</span>
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="font-headline text-headline-lg tabular-nums">
              {validation?.business_rules?.summary?.affected_rows != null
                ? validation.business_rules.summary.affected_rows.toLocaleString()
                : '0'}
            </span>
            <StatusBadge status={validation?.business_rules?.status || 'not_applicable'} />
          </div>
          <span className="text-body-sm text-light-on-surface-variant">
            {valIssues.length} active rule alert(s) · Drill-down
          </span>
        </article>

        <article
          onClick={() => setPage('anomalies')}
          className="diq-card cursor-pointer hover:border-light-primary flex flex-col justify-between gap-gutter-sm"
        >
          <span className="font-label text-label-md text-light-on-surface-variant">Multivariate Anomalies</span>
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="font-headline text-headline-lg tabular-nums">
              {anomalies?.method_comparison?.consensus_flagged_2plus ?? '—'}
            </span>
            <StatusBadge status={anomalies?.status || 'pending'} />
          </div>
          <span className="text-body-sm text-light-on-surface-variant">2+ detector consensus (IF / LOF / Dist)</span>
        </article>

        <article
          onClick={() => setPage('decision_trust')}
          className="diq-card cursor-pointer hover:border-light-primary flex flex-col justify-between gap-gutter-sm"
        >
          <span className="font-label text-label-md text-light-on-surface-variant">Decision Readiness</span>
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="font-headline text-headline-lg tabular-nums">
              {trust?.recommendation_stability_score != null ? `${trust.recommendation_stability_score}/100` : '—'}
            </span>
            <StatusBadge status={trust?.trust_status || 'pending'} />
          </div>
          <span className="text-body-sm text-light-on-surface-variant">
            {experiments.length} ML experiment(s) recorded
          </span>
        </article>
      </section>

      {/* Middle Bento: Quality Visualization (7 cols) + Key Business KPIs & Evidence (5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
        <article className="lg:col-span-7 diq-card flex flex-col gap-gutter-md">
          <header className="flex items-center justify-between">
            <div>
              <h2 className="font-title text-title-md">Data Health & Quality Dimensions</h2>
              <p className="text-body-sm text-light-on-surface-variant">Measured structural quality vs inferred accuracy proxies</p>
            </div>
            <button type="button" onClick={() => setPage('quality')} className="text-label-md font-label text-light-primary dark:text-dark-primary hover:underline">
              Inspect Quality →
            </button>
          </header>
          {dims.length > 0 ? (
            <HorizontalBarChart
              data={qualityChart.data ?? { bars: [], valueLabel: 'Quality score', unit: 'percent' }}
              title="Data Health & Quality Dimensions"
              chartId="overview-quality-dimensions"
              datasetId={`${activeDatasetId}:${activeVersionId ?? 'active'}`}
              sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/quality`}
              description="Measured structural quality scores and inferred accuracy proxies for the active dataset."
              measurement="Score from 0 to 100% for each quality dimension. Inferred proxy dimensions are colored amber."
              interpretation="Longer bars mean higher quality. The dashed line marks the 90% target. Hover or focus a bar to read the backend evidence text."
              importance="Shows which quality dimensions hold the dataset back before analysis or modeling."
              threshold="Scores below 90% need review. Inferred proxies are warning indicators, not measured facts."
              error={qualityChart.error}
              onRetry={() => qualityQ.refetch()}
              sortable
              height={240}
            />
          ) : (
            <HonestStateCard title="Quality Profile" status={qualityQ.isError ? 'error' : 'pending'} reason={qualityQ.isError ? `Could not load quality: ${qualityQ.error instanceof Error ? qualityQ.error.message : 'request failed'}` : 'Click Run Pipeline to evaluate quality dimensions.'} />
          )}
        </article>

        <article className="lg:col-span-5 diq-card flex flex-col justify-between gap-gutter-md">
          <header className="flex items-center justify-between">
            <div>
              <h2 className="font-title text-title-md">Adapter Business KPIs ({activeDataset.industry})</h2>
              <p className="text-body-sm text-light-on-surface-variant">Click any KPI to inspect formula and evidence</p>
            </div>
            <button type="button" onClick={() => setPage('business')} className="text-label-md font-label text-light-primary dark:text-dark-primary hover:underline">
              All KPIs →
            </button>
          </header>
          <div className="flex flex-col gap-gutter-sm">
            {kpis.length === 0 && <p className="text-body-sm text-light-on-surface-variant">No domain KPIs computed yet.</p>}
            {kpis.map((k: any) => (
              <button
                key={k.id}
                type="button"
                onClick={() => {
                  setContextDetail({
                    title: k.name,
                    subtitle: `${k.value} ${k.unit}`,
                    methodology: `Formula: ${k.formula} | Aggregation: ${k.aggregation} | Filter: ${k.filters}`,
                    evidence: [`Source columns: ${k.source_columns.join(', ')}`, k.limitations || 'Computed directly from verified records.'],
                    nextAction: { label: 'Open Business Intelligence', page: 'business' },
                  });
                  setContextOpen(true);
                }}
                className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container hover:border-light-primary border border-transparent text-left flex items-center justify-between gap-2 transition-colors"
              >
                <div>
                  <div className="font-label text-label-md text-light-primary dark:text-dark-primary">{k.name}</div>
                  <div className="font-mono text-mono-sm text-light-on-surface-variant">{k.formula}</div>
                </div>
                <div className="font-mono text-mono-md font-semibold tabular-nums">
                  {typeof k.value === 'number' ? k.value.toLocaleString() : k.value} {k.unit}
                </div>
              </button>
            ))}
          </div>
        </article>
      </section>

      {/* Bottom Bento: Top Anomalies + Recommended Next Actions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
        <article className="lg:col-span-7 diq-card flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md">Top Flagged Anomalies (Evidence Triage)</h2>
            <button type="button" onClick={() => setPage('anomalies')} className="text-label-md font-label text-light-primary dark:text-dark-primary hover:underline">
              Triage All →
            </button>
          </div>
          {topAnomalies.length === 0 ? (
            <p className="text-body-sm text-light-on-surface-variant">No multivariate anomalies flagged or module pending.</p>
          ) : (
            <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {topAnomalies.map((a: any, i: number) => (
                <div key={i} className="py-gutter-md flex items-start justify-between gap-gutter-md">
                  <div>
                    <div className="font-mono text-mono-md">
                      Row #{a.row_index} · {a.affected_features.join(', ')}
                    </div>
                    <p className="text-body-sm text-light-on-surface-variant mt-0.5">{a.business_context}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-mono-sm tabular-nums">score {a.anomaly_score}</span>
                    <StatusBadge status={a.classification === 'potential_business_risk' ? 'high' : 'warning'} text={a.classification.replace(/_/g, ' ')} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="lg:col-span-5 diq-card flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md">Recommended Next Actions</h2>
          <div className="flex flex-col gap-gutter-sm">
            <button type="button" onClick={() => setPage('contracts')} className="diq-btn-secondary justify-between w-full">
              <span>Review Data Contract & Contextual Exceptions</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
            <button type="button" onClick={() => setPage('ml_studio')} className="diq-btn-secondary justify-between w-full">
              <span>Assess ML Feasibility & Train Models</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
            <button type="button" onClick={() => setPage('decision_studio')} className="diq-btn-secondary justify-between w-full">
              <span>Simulate Scenarios & Optimize Budget</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
            <button type="button" onClick={() => setPage('ai_analyst')} className="diq-btn-primary justify-between w-full">
              <span>Ask Grounded AI Analyst / Run SQL</span>
              <span className="material-symbols-outlined text-[18px]">auto_awesome</span>
            </button>
          </div>
        </article>
      </section>
    </div>
  );
};
