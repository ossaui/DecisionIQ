'use client';
import React, { useState } from 'react';
import { MetricOrbit } from '@/components/visuals/MetricOrbit';
import { useQuery } from '@tanstack/react-query';
import { QualityBarChart } from '@/components/charts/QualityBarChart';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';
import { NavPage } from '@/types/decisioniq';

const PIPELINE_STEPS: Array<{ label: string; page: NavPage; icon: string }> = [
  { label: 'Upload', page: 'datasets', icon: 'upload_file' },
  { label: 'Understand', page: 'explorer', icon: 'search' },
  { label: 'Validate', page: 'contracts', icon: 'gavel' },
  { label: 'Analyze', page: 'statistics', icon: 'bar_chart' },
  { label: 'Predict', page: 'ml_studio', icon: 'model_training' },
  { label: 'Decide', page: 'decision_studio', icon: 'tune' },
  { label: 'Report', page: 'reports', icon: 'description' },
];

type MetricProps = {
  label: string;
  value: React.ReactNode;
  caption: React.ReactNode;
  icon: string;
  color: string;
  variant: 'sphere' | 'ring' | 'wave' | 'cube';
  onClick: () => void;
  status?: React.ReactNode;
};

function MetricCard({ label, value, caption, icon, color, variant, onClick, status }: MetricProps) {
  return (
    <button type="button" onClick={onClick} className="diq-card diq-metric-card" style={{ '--metric-accent': color } as React.CSSProperties}>
      <MetricOrbit variant={variant} color={color} />
      <div className="diq-metric-content">
        <div className="flex items-center gap-2 text-label-lg leading-tight">
          <span className="material-symbols-outlined text-[18px]" style={{ color }} aria-hidden="true">{icon}</span>{label}
        </div>
        <span className="diq-metric-value">{value}</span>
        <div className="text-body-sm text-light-on-surface-variant leading-snug">{caption}</div>
        {status}
      </div>
    </button>
  );
}

export const OverviewPage: React.FC = () => {
  const { activeDatasetId, activeDataset, activeVersionId, setPage, setActiveDatasetId, refreshWorkspace, pushToast, setContextDetail, setContextOpen, theme, setOnboardingOpen } =
    useWorkspace();
  const [demoBusy, setDemoBusy] = useState<string | null>(null);
  const [dimensionFilter, setDimensionFilter] = useState<'all' | 'measured' | 'inferred'>('all');
  const colors = theme === 'dark'
    ? ['#A6E7D4', '#F5BE98', '#C9B7F6', '#A9C9E9']
    : ['#146B57', '#98542D', '#725B8F', '#3B6794'];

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
    if (demoBusy) return;
    setDemoBusy(sampleKey);
    try {
      pushToast('info', `Loading ${sampleKey} demo workspace...`);
      const res = await api.loadDemo(sampleKey);
      await refreshWorkspace();
      setActiveDatasetId(res.dataset.id);
      pushToast('success', `Loaded ${res.dataset.name}`);
      setOnboardingOpen(false);
      try { localStorage.setItem('diq_onboarded', '1'); } catch { /* private mode */ }
    } catch (err: any) {
      pushToast('error', err.message);
    } finally {
      setDemoBusy(null);
    }
  };

  if (!activeDatasetId || !activeDataset) {
    const demos = [
      { key: 'manufacturing', title: 'Manufacturing', desc: '10,000 telemetry rows · Predictive maintenance and sensor reliability', icon: 'precision_manufacturing', variant: 'cube' as const },
      { key: 'banking', title: 'Banking', desc: '45,211 campaign rows · Conversion modeling and risk indicators', icon: 'account_balance', variant: 'ring' as const },
      { key: 'retail', title: 'Retail · Supermarket', desc: '50,783 transactions · Sales, stores and purchase patterns', icon: 'shopping_cart', variant: 'wave' as const },
    ];
    return (
      <div className="flex flex-col gap-section">
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-5 py-3">
          <div className="space-y-3">
            <h1 className="diq-hero-title">Data intelligence <em>workspace.</em></h1>
            <p className="text-body-lg text-light-on-surface-variant max-w-2xl">Explore, validate and understand your data before making decisions.</p>
          </div>
          <button type="button" onClick={() => setPage('datasets')} className="diq-btn-primary self-start md:self-end"><span className="material-symbols-outlined" aria-hidden="true">upload_file</span> Upload dataset</button>
        </section>
        <section>
          <div className="flex items-end justify-between gap-3 mb-4">
            <div><h2 className="font-title text-title-md">Explore sample workspaces</h2><p className="text-body-sm text-light-on-surface-variant mt-1">Choose an isolated, real-world dataset to try DecisionIQ.</p></div>
            <span className="text-label-md text-light-on-surface-variant">Sample data</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {demos.map((demo, i) => (
              <button key={demo.key} type="button" onClick={() => launchDemo(demo.key)} disabled={!!demoBusy} className="diq-card diq-metric-card flex flex-col justify-between gap-5 min-h-[190px]" style={{ '--metric-accent': colors[i] } as React.CSSProperties}>
                <MetricOrbit variant={demo.variant} color={colors[i]} />
                <div className="diq-metric-content !gap-4">
                  <span className="material-symbols-outlined text-[22px]" style={{ color: colors[i] }} aria-hidden="true">{demo.icon}</span>
                  <h3 className="font-headline text-headline-md">{demo.title}</h3>
                  <p className="text-body-sm text-light-on-surface-variant">{demo.desc}</p>
                </div>
                <span className="flex items-center gap-2 text-label-lg text-light-primary">{demoBusy === demo.key ? 'Loading sample…' : 'Open workspace'} <span className={`material-symbols-outlined text-[18px] ${demoBusy === demo.key ? 'animate-spin' : ''}`} aria-hidden="true">{demoBusy === demo.key ? 'sync' : 'arrow_forward'}</span></span>
              </button>
            ))}
          </div>
        </section>
        <section className="diq-card flex flex-col gap-4">
          <div><h2 className="font-title text-title-md">From raw data to reliable decisions</h2><p className="text-body-sm text-light-on-surface-variant mt-1">Follow the workflow or jump into any module.</p></div>
          <div className="flex flex-wrap gap-2">{PIPELINE_STEPS.map((step) => <button type="button" key={step.page} onClick={() => setPage(step.page)} className="diq-step"><span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">{step.icon}</span>{step.label}<span className="material-symbols-outlined text-[14px]" aria-hidden="true">chevron_right</span></button>)}</div>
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

  const dims = (quality?.dimensions || []).filter((d: any) => d.score != null);
  const filteredDims = dims.filter((d: any) => dimensionFilter === 'all' || (dimensionFilter === 'inferred' ? d.measurement_type === 'inferred_proxy' : d.measurement_type !== 'inferred_proxy'));

  const kpis = (business?.kpis || []).filter((k: any) => k.status === 'computed').slice(0, 4);
  const topAnomalies = anomalies?.multivariate?.anomalies?.slice(0, 3) || [];
  const valIssues = validation?.business_rules?.issues || [];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pt-2 pb-3">
        <div>
          <h1 className="diq-hero-title">Intelligence <em>overview.</em></h1>
          <p className="text-body-md text-light-on-surface-variant mt-4 flex flex-wrap items-center gap-2">
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">dataset</span>
            <span>{activeDataset.name}</span><span>·</span>
            <span>{activeDataset.row_count.toLocaleString()} rows × {activeDataset.column_count} columns</span><span>·</span>
            <span className="capitalize">{activeDataset.industry} adapter</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPage('datasets')} className="diq-btn-secondary"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span> Upload data</button>
          <button type="button" onClick={() => setPage('ai_analyst')} className="diq-btn-primary"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">auto_awesome</span> Ask analyst</button>
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5" aria-label="Key metrics">
        <MetricCard label="Measured quality" icon="verified" color={colors[0]} variant="cube" onClick={() => setPage('quality')}
          value={qualityQ.isFetching && !quality ? '…' : quality?.overall_measured_quality_score != null ? `${quality.overall_measured_quality_score}%` : '—'}
          caption={qualityQ.isError ? 'Could not load quality' : quality?.measured_dimensions_count != null ? `${quality.measured_dimensions_count} measured dimensions` : 'Awaiting quality profile'}
          status={<StatusBadge status={quality?.overall_measured_quality_score == null ? 'pending' : quality.overall_measured_quality_score >= 85 ? 'passed' : 'warning'} text={quality?.quality_grade ? `Grade ${quality.quality_grade}` : undefined} />} />
        <MetricCard label="Rule flags" icon="rule" color={colors[1]} variant="ring" onClick={() => setPage('contracts')}
          value={validationQ.isFetching && !validation ? '…' : validation?.business_rules?.summary?.affected_rows?.toLocaleString() ?? '—'}
          caption={validationQ.isError ? 'Could not load validation' : validation?.business_rules ? `${valIssues.length} rule alerts` : 'Awaiting validation'}
          status={<StatusBadge status={validation?.business_rules?.status || 'pending'} />} />
        <MetricCard label="Anomalies" icon="scatter_plot" color={colors[2]} variant="wave" onClick={() => setPage('anomalies')}
          value={anomaliesQ.isFetching && !anomalies ? '…' : anomalies?.method_comparison?.consensus_flagged_2plus ?? '—'}
          caption={anomaliesQ.isError ? 'Could not load anomalies' : 'Flagged by 2+ detectors'}
          status={<StatusBadge status={anomalies?.status || 'pending'} />} />
        <MetricCard label="Decision readiness" icon="shield" color={colors[3]} variant="sphere" onClick={() => setPage('decision_trust')}
          value={trustQ.isFetching && !trust ? '…' : trust?.recommendation_stability_score != null ? `${trust.recommendation_stability_score}/100` : '—'}
          caption={experimentsQ.isError ? 'Could not load experiments' : experimentsQ.data ? `${experiments.length} ML experiments` : 'Awaiting reliability results'}
          status={<StatusBadge status={trust?.trust_status || 'pending'} />} />
      </section>

      {/* Middle Bento: Quality Visualization (7 cols) + Key Business KPIs & Evidence (5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
        <article className="lg:col-span-7 diq-card flex flex-col gap-gutter-md">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-title text-title-md">Data health</h2>
              <p className="text-body-sm text-light-on-surface-variant">Quality scores by dimension</p>
            </div>
            <select value={dimensionFilter} onChange={(e) => setDimensionFilter(e.target.value as typeof dimensionFilter)} aria-label="Filter quality dimensions" className="rounded-lg border border-light-outline-variant bg-light-surface-container-low py-2 px-3 text-body-sm">
              <option value="all">All dimensions</option><option value="measured">Measured</option><option value="inferred">Inferred proxies</option>
            </select>
          </header>
          {qualityQ.isFetching && !quality ? <div className="diq-skeleton h-64" role="status" aria-label="Loading quality dimensions" /> : filteredDims.length > 0 ? (
            <QualityBarChart dimensions={filteredDims} height={280} />
          ) : (
            <HonestStateCard title="Quality profile" status={qualityQ.isError ? 'failed' : 'pending'} reason={qualityQ.isError ? 'Could not retrieve this profile. Check the API connection or retry the pipeline.' : dims.length ? 'No dimensions match the selected filter.' : 'Run the pipeline to evaluate quality dimensions.'} />
          )}
          <button type="button" onClick={() => setPage('quality')} className="text-label-md text-light-primary text-left hover:underline">Inspect quality <span aria-hidden="true">→</span></button>
        </article>

        <article className="lg:col-span-5 diq-card flex flex-col gap-gutter-md">
          <header className="flex items-center justify-between">
            <div>
              <h2 className="font-title text-title-md">Business indicators</h2>
              <p className="text-body-sm text-light-on-surface-variant">Inspect the underlying formula and evidence</p>
            </div>
            <button type="button" onClick={() => setPage('business')} className="text-label-md font-label text-light-primary dark:text-dark-primary hover:underline">
              All KPIs →
            </button>
          </header>
          <div className="flex flex-col gap-gutter-sm">
            {businessQ.isFetching && !business ? <div className='diq-skeleton h-24' aria-label='Loading business indicators' /> : kpis.length === 0 && <p className='text-body-sm text-light-on-surface-variant'>{businessQ.isError ? 'Could not load business indicators.' : 'No domain KPIs computed yet.'}</p>}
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
                className="diq-list-row justify-between"
              >
                <span className="diq-module-icon"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">monitoring</span></span>
                <div className="flex-1 min-w-0">
                  <div className="font-label text-label-lg">{k.name}</div>
                  <div className="text-body-sm text-light-on-surface-variant truncate">{k.formula}</div>
                </div>
                <div className="font-label text-label-lg font-semibold tabular-nums text-right shrink-0">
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
            <h2 className="font-title text-title-md">Flagged anomalies</h2>
            <button type="button" onClick={() => setPage('anomalies')} className="text-label-md font-label text-light-primary dark:text-dark-primary hover:underline">
              Review all →
            </button>
          </div>
          {topAnomalies.length === 0 ? (
            <p className="text-body-sm text-light-on-surface-variant">{anomaliesQ.isFetching ? 'Loading anomalies…' : anomaliesQ.isError ? 'Could not load anomalies.' : 'No multivariate anomalies returned.'}</p>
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
          <h2 className="font-title text-title-md">Recommended actions</h2>
          <div className="flex flex-col">
            {([
              { page: 'contracts', icon: 'rule', label: 'Review contracts & contextual exceptions' },
              { page: 'ml_studio', icon: 'model_training', label: 'Assess feasibility & train models' },
              { page: 'decision_studio', icon: 'tune', label: 'Simulate scenarios & optimize' },
              { page: 'ai_analyst', icon: 'auto_awesome', label: 'Ask grounded AI analyst' },
            ] as { page: NavPage; icon: string; label: string }[]).map((action) => (
              <button type="button" key={action.page} onClick={() => setPage(action.page)} className="diq-list-row">
                <span className="diq-module-icon"><span className="material-symbols-outlined text-[18px]" aria-hidden="true">{action.icon}</span></span>
                <span className="flex-1 font-label text-label-lg">{action.label}</span>
                <span className="material-symbols-outlined diq-row-arrow text-[18px] text-light-outline" aria-hidden="true">arrow_forward</span>
              </button>
            ))}
          </div>
        </article>
      </section>
      <section className="flex flex-wrap items-center gap-2 pb-5">
        <span className="font-label text-label-md text-light-on-surface-variant mr-2">Workflow</span>
        {PIPELINE_STEPS.map((step) => <button type="button" key={step.page} onClick={() => setPage(step.page)} className="diq-step"><span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">{step.icon}</span>{step.label}</button>)}
      </section>
    </div>
  );
};
