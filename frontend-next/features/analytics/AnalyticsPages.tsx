'use client';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EChartBox } from '@/components/charts/EChartBox';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

export const StatisticsPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, setPage } = useWorkspace();
  const profQ = useQuery({
    queryKey: ['profiling', activeDatasetId, activeVersionId],
    queryFn: () => api.getProfiling(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });
  const advQ = useQuery({
    queryKey: ['statistics', activeDatasetId, activeVersionId],
    queryFn: () => api.getStatistics(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });

  if (!activeDatasetId) return <HonestStateCard title="Statistical Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const statCols = (profQ.data?.modules?.statistical?.result?.columns || []).filter((c: any) => c.status === 'profiled');
  const adv = advQ.data;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Statistical Intelligence & Hypothesis Testing</h1>
        <p className="text-body-md text-light-on-surface-variant">
          Descriptive distributions, bootstrap 95% confidence intervals, assumption-checked group tests, and effect sizes.
        </p>
      </div>

      {/* Numeric Summary Matrix matching executive_descriptive_summary_dashboard */}
      <section className="diq-card overflow-x-auto">
        <h2 className="font-title text-title-md mb-3">Numeric Feature Summary Matrix</h2>
        {statCols.length === 0 ? (
          <p className="text-body-sm text-light-on-surface-variant">No continuous numerical columns detected.</p>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant">
              <tr>
                <th className="px-3 py-2 text-label-md">Feature</th>
                <th className="px-3 py-2 text-label-md text-right">Count</th>
                <th className="px-3 py-2 text-label-md text-right">Mean</th>
                <th className="px-3 py-2 text-label-md text-right">Std Dev</th>
                <th className="px-3 py-2 text-label-md text-right">Median</th>
                <th className="px-3 py-2 text-label-md text-right">IQR</th>
                <th className="px-3 py-2 text-label-md text-right">Skew</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/60 font-mono text-mono-sm tabular-nums">
              {statCols.map((c: any) => (
                <tr key={c.column_name}>
                  <td className="px-3 py-2">{c.column_name}</td>
                  <td className="px-3 py-2 text-right">{c.valid_count.toLocaleString()}</td>
                  <td className="px-3 py-2 text-right">{c.central_tendency?.mean?.toFixed(3)}</td>
                  <td className="px-3 py-2 text-right">{c.dispersion?.standard_deviation?.toFixed(3)}</td>
                  <td className="px-3 py-2 text-right">{c.central_tendency?.median?.toFixed(3)}</td>
                  <td className="px-3 py-2 text-right">{c.dispersion?.iqr?.toFixed(3)}</td>
                  <td className="px-3 py-2 text-right">{c.distribution?.skewness?.toFixed(3) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Group Hypothesis Comparisons */}
      {adv?.group_comparisons && adv.group_comparisons.length > 0 && (
        <section className="diq-card flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md">Assumption-Checked Group Comparisons</h2>
          <p className="text-body-sm text-light-on-surface-variant">{adv.limitations}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            {adv.group_comparisons.slice(0, 6).map((gc: any, idx: number) => (
              <div key={idx} className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-md">{gc.numeric_column} ~ {gc.group_column}</span>
                  <StatusBadge status={gc.statistically_significant ? 'computed' : 'not_applicable'} text={gc.method.replace(/_/g, ' ')} />
                </div>
                <div className="font-mono text-mono-sm tabular-nums">
                  p = {gc.p_value} · {gc.effect_size.metric} = {gc.effect_size.value} · n = {gc.sample_size.toLocaleString()}
                </div>
                <p className="text-body-sm text-light-on-surface-variant">{gc.plain_language_interpretation}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export const MissingPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, setPage } = useWorkspace();
  const profQ = useQuery({
    queryKey: ['profiling', activeDatasetId, activeVersionId],
    queryFn: () => api.getProfiling(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });
  if (!activeDatasetId) return <HonestStateCard title="Missing-Value Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const m = profQ.data?.modules?.missing_values?.result;
  if (!m) return <div className="diq-card">Loading missingness profile...</div>;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Missing-Value Intelligence</h1>
        <p className="text-body-md text-light-on-surface-variant">
          Completeness: {m.summary.completeness_percentage}% · Complete rows: {m.summary.complete_rows.toLocaleString()} ({m.summary.complete_row_percentage}%)
        </p>
      </div>
      <section className="diq-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              <th className="px-3 py-2 text-label-md">Column</th>
              <th className="px-3 py-2 text-label-md text-right">Missing Count</th>
              <th className="px-3 py-2 text-label-md text-right">Missing %</th>
              <th className="px-3 py-2 text-label-md">Severity</th>
              <th className="px-3 py-2 text-label-md">Recommendation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant/60">
            {m.columns.map((c: any) => (
              <tr key={c.column_name}>
                <td className="px-3 py-2 font-mono text-mono-sm">{c.column_name}</td>
                <td className="px-3 py-2 font-mono text-mono-sm text-right tabular-nums">{c.missing_count.toLocaleString()}</td>
                <td className="px-3 py-2 font-mono text-mono-sm text-right tabular-nums">{c.missing_percentage}%</td>
                <td className="px-3 py-2"><StatusBadge status={c.severity === 'complete' ? 'passed' : c.severity} /></td>
                <td className="px-3 py-2 text-body-sm text-light-on-surface-variant">{c.recommended_action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};

export const RelationshipsPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, setContextDetail, setContextOpen, setPage } = useWorkspace();
  const [selectedPair, setSelectedPair] = useState<string>('Click any heatmap cell to inspect correlation details and p-value.');
  const relQ = useQuery({
    queryKey: ['relationships', activeDatasetId, activeVersionId],
    queryFn: () => api.getRelationships(activeDatasetId!, undefined, activeVersionId),
    enabled: !!activeDatasetId,
  });

  if (!activeDatasetId) return <HonestStateCard title="Relationship Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const data = relQ.data;
  if (!data) return <div className="diq-card">Computing correlations, Cramér&apos;s V, and relationship network...</div>;
  if (data.status === 'not_applicable') return <HonestStateCard title="Relationship Intelligence" status="not_applicable" reason="Insufficient numeric/categorical columns for association analysis." />;

  const base = data.base_relationships || {};
  const numCols: string[] = base.numeric_columns || [];
  const pearsonList = (base.numeric_relationships || []).filter((r: any) => r.method === 'pearson');
  const pairLookup: Record<string, any> = {};
  pearsonList.forEach((r: any) => {
    pairLookup[`${r.column_a}|${r.column_b}`] = r;
    pairLookup[`${r.column_b}|${r.column_a}`] = r;
  });

  const heatPoints: Array<[number, number, number]> = [];
  numCols.slice(0, 10).forEach((c1, i) => {
    numCols.slice(0, 10).forEach((c2, j) => {
      if (i === j) heatPoints.push([i, j, 1.0]);
      else {
        const match = pairLookup[`${c1}|${c2}`];
        heatPoints.push([i, j, match ? Number(match.coefficient.toFixed(2)) : 0]);
      }
    });
  });

  const heatmapOption = {
    tooltip: { position: 'top' },
    grid: { top: 20, bottom: 80, left: 120, right: 20 },
    xAxis: { type: 'category', data: numCols.slice(0, 10), axisLabel: { rotate: 30, fontSize: 11 } },
    yAxis: { type: 'category', data: numCols.slice(0, 10), axisLabel: { fontSize: 11 } },
    visualMap: { min: -1, max: 1, calculable: true, orient: 'horizontal', left: 'center', bottom: 0, inRange: { color: ['#006A61', '#F7F9FC', '#0032C7'] } },
    series: [{ type: 'heatmap', data: heatPoints, label: { show: numCols.length <= 8 } }],
  };

  const net = data.network || { nodes: [], edges: [] };
  const networkOption = {
    tooltip: {},
    series: [
      {
        type: 'graph',
        layout: 'force',
        roam: true,
        label: { show: true, position: 'right', fontSize: 11 },
        force: { repulsion: 160, edgeLength: 90 },
        data: net.nodes.map((n: any) => ({
          name: n.id,
          symbolSize: 20,
          itemStyle: { color: n.group === 'numeric' ? '#0032C7' : '#006A61' },
        })),
        edges: net.edges.slice(0, 50).map((e: any) => ({
          source: e.source,
          target: e.target,
          value: e.signed_value,
          lineStyle: { width: Math.max(1, e.weight * 4), opacity: 0.7 },
        })),
      },
    ],
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Relationship & Feature Intelligence</h1>
        <p className="text-body-md text-light-on-surface-variant">
          {base.interpretation_warning || 'Association does not establish causation. FDR-adjusted p-values reported.'}
        </p>
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
        <article className="lg:col-span-7 diq-card flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md">Pearson Correlation Matrix (r)</h2>
          {numCols.length >= 2 ? (
            <EChartBox
              option={heatmapOption}
              height={340}
              title="Correlation Heatmap"
              onEvents={{
                click: (params: any) => {
                  const c1 = numCols[params.value[0]];
                  const c2 = numCols[params.value[1]];
                  const match = pairLookup[`${c1}|${c2}`];
                  const txt = match
                    ? `${c1} × ${c2}: r = ${match.coefficient.toFixed(3)}, adj_p = ${match.adjusted_p_value?.toExponential(2)} (${match.strength}, n=${match.observations.toLocaleString()})`
                    : `${c1} × ${c2}: identity / insufficient overlap`;
                  setSelectedPair(txt);
                  setContextDetail({
                    title: `${c1} × ${c2}`,
                    subtitle: txt,
                    methodology: 'Pearson linear correlation with Benjamini-Hochberg FDR multiple-testing correction.',
                    evidence: ['Correlation measures linear co-movement only; never infer causation without controlled study.'],
                  });
                  setContextOpen(true);
                },
              }}
            />
          ) : (
            <HonestStateCard title="Correlation Heatmap" status="not_applicable" reason="Fewer than 2 continuous numeric columns." />
          )}
          <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant font-mono text-mono-sm">
            {selectedPair}
          </div>
        </article>

        <article className="lg:col-span-5 diq-card flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-md">Feature Relationship Network</h2>
          {net.nodes.length >= 2 && net.edges.length > 0 ? (
            <EChartBox option={networkOption} height={340} title="Feature Network" />
          ) : (
            <HonestStateCard title="Relationship Network" status="not_applicable" reason="No edges above association reporting threshold." />
          )}
        </article>
      </section>
    </div>
  );
};

export const TemporalPage: React.FC = () => {
  const { activeDatasetId, setPage } = useWorkspace();
  const tempQ = useQuery({
    queryKey: ['temporal', activeDatasetId],
    queryFn: () => api.getTemporal(activeDatasetId!),
    enabled: !!activeDatasetId,
  });

  if (!activeDatasetId) return <HonestStateCard title="Temporal Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const data = tempQ.data;
  if (!data) return <div className="diq-card">Analyzing temporal patterns...</div>;
  if (data.status === 'not_applicable' || data.status === 'insufficient_data') {
    return <HonestStateCard title="Temporal Intelligence" status={data.status} reason={data.reason} />;
  }

  const lineOption = {
    tooltip: { trigger: 'axis' },
    legend: { data: ['Observed', 'Rolling Mean'] },
    dataZoom: [{ type: 'inside' }, { type: 'slider' }],
    xAxis: { type: 'category', data: (data.series || []).map((p: any) => p.timestamp) },
    yAxis: { type: 'value' },
    series: [
      { name: 'Observed', type: 'line', data: (data.series || []).map((p: any) => p.value), lineStyle: { color: '#0032C7' } },
      { name: 'Rolling Mean', type: 'line', data: (data.series || []).map((p: any) => p.rolling_mean), lineStyle: { color: '#006A61', width: 2 } },
    ],
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-headline text-headline-lg">Temporal Intelligence ({data.metric_label})</h1>
          <p className="text-body-md text-light-on-surface-variant">
            Date column: <span className="font-mono">{data.date_column}</span> · Trend: {data.trend.direction} (p={data.trend.p_value}) · Change-point: {data.change_point.timestamp}
          </p>
        </div>
        <StatusBadge status={data.forecasting_readiness.status} text={`Forecasting: ${data.forecasting_readiness.status}`} />
      </div>

      <article className="diq-card">
        <EChartBox option={lineOption} height={340} title="Temporal Series & Rolling Trend" />
      </article>
    </div>
  );
};

export const BusinessPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, setPage } = useWorkspace();
  const biQ = useQuery({
    queryKey: ['business', activeDatasetId, activeVersionId],
    queryFn: () => api.getBusiness(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });
  if (!activeDatasetId) return <HonestStateCard title="Business Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const data = biQ.data;
  if (!data) return <div className="diq-card">Computing adapter KPIs...</div>;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Business Intelligence ({data.industry} adapter)</h1>
        <p className="text-body-md text-light-on-surface-variant">{data.disclaimer}</p>
      </div>
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg">
        {(data.kpis || []).map((k: any) => (
          <article key={k.id} className="diq-card flex flex-col justify-between gap-gutter-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-title text-title-md">{k.name}</span>
              <StatusBadge status={k.status} />
            </div>
            <div className="font-headline text-headline-lg tabular-nums">
              {k.value !== null ? `${Number(k.value).toLocaleString()} ${k.unit}` : 'Not Applicable'}
            </div>
            <div className="font-mono text-mono-sm text-light-on-surface-variant">{k.formula}</div>
            {k.limitations && <p className="text-body-sm text-warning">{k.limitations}</p>}
          </article>
        ))}
      </section>
    </div>
  );
};

export const DiagnosticsPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, pushToast, setPage } = useWorkspace();
  const profQ = useQuery({
    queryKey: ['profiling', activeDatasetId, activeVersionId],
    queryFn: () => api.getProfiling(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });
  const [metricCol, setMetricCol] = useState('');
  const [dimCol, setDimCol] = useState('');
  const [diagRes, setDiagRes] = useState<any>(null);

  if (!activeDatasetId) return <HonestStateCard title="Diagnostic Root-Cause" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const cols = profQ.data?.modules?.structural?.result?.columns || [];
  const numCols = cols.filter((c: any) => ['integer', 'float'].includes(c.detected_type)).map((c: any) => c.column_name);
  const catCols = cols.filter((c: any) => !['integer', 'float'].includes(c.detected_type)).map((c: any) => c.column_name);

  const runDiag = async () => {
    const m = metricCol || numCols[0];
    if (!m) return;
    try {
      const res = await api.runDiagnostics(activeDatasetId, { metric_column: m, dimension_column: dimCol || undefined });
      setDiagRes(res);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Diagnostic & Root-Cause Intelligence</h1>
        <p className="text-body-md text-light-on-surface-variant">Decompose metric variation across segments and numeric drivers without conflating correlation with causation.</p>
      </div>
      <div className="diq-card flex flex-wrap items-center gap-gutter-md">
        <select value={metricCol || numCols[0] || ''} onChange={(e) => setMetricCol(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          {numCols.map((c: string) => <option key={c} value={c}>Metric: {c}</option>)}
        </select>
        <select value={dimCol} onChange={(e) => setDimCol(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          <option value="">Auto-select Segment Dimension</option>
          {catCols.map((c: string) => <option key={c} value={c}>Segment: {c}</option>)}
        </select>
        <button type="button" onClick={runDiag} className="diq-btn-primary">Run Driver Analysis</button>
      </div>

      {diagRes && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
          <article className="lg:col-span-6 diq-card flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-md">Epistemic Findings</h2>
            {(diagRes.findings || []).map((f: any, idx: number) => (
              <div key={idx} className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-label text-label-md">{f.title}</span>
                  <StatusBadge status={f.epistemic_level === 'observed_fact' ? 'passed' : 'warning'} text={f.epistemic_level.replace(/_/g, ' ')} />
                </div>
                <p className="text-body-sm text-light-on-surface-variant">{f.detail}</p>
              </div>
            ))}
          </article>
          <article className="lg:col-span-6 diq-card">
            <h2 className="font-title text-title-md mb-2">Segment Mean vs Global Mean ({diagRes.dimension_column})</h2>
            {diagRes.segment_drivers?.length > 0 ? (
              <EChartBox
                option={{
                  tooltip: { trigger: 'axis' },
                  xAxis: { type: 'category', data: diagRes.segment_drivers.map((s: any) => s.segment), axisLabel: { rotate: 25 } },
                  yAxis: { type: 'value' },
                  series: [{ type: 'bar', data: diagRes.segment_drivers.map((s: any) => s.delta_vs_global_mean), itemStyle: { color: '#0032C7' } }],
                }}
                height={260}
                title="Segment Drivers"
              />
            ) : (
              <p className="text-body-sm text-light-on-surface-variant">No segment breakdown available.</p>
            )}
          </article>
        </section>
      )}
    </div>
  );
};
