'use client';
import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { HorizontalBarChart } from '@/components/visualizations/statistical/HorizontalBarChart';
import { adaptCorrelationMatrix, adaptMissingBars, adaptNumericDrivers, adaptRelationshipNetwork, adaptSegmentDrivers, adaptTemporalSeries } from '@/lib/visualizations/adapters';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

const CorrelationHeatmap = dynamic(() => import('@/components/visualizations/statistical/CorrelationHeatmap').then((mod) => mod.CorrelationHeatmap), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[260px] w-full" aria-hidden="true" />,
});
const RelationshipNetworkChart = dynamic(() => import('@/components/visualizations/statistical/RelationshipNetworkChart').then((mod) => mod.RelationshipNetworkChart), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[340px] w-full" aria-hidden="true" />,
});
const TemporalSeriesChart = dynamic(() => import('@/components/visualizations/statistical/TemporalSeriesChart').then((mod) => mod.TemporalSeriesChart), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[340px] w-full" aria-hidden="true" />,
});

function errText(error: unknown): string {
  return error instanceof Error ? error.message : 'The server response could not be read.';
}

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

  if (profQ.isError) {
    return <HonestStateCard title="Statistical Intelligence" status="error" reason={`Could not load the profiling report: ${errText(profQ.error)}`} actionLabel="Retry" onAction={() => profQ.refetch()} />;
  }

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
      {advQ.isError && (
        <div className="diq-card text-body-sm text-warning" role="alert">
          Group comparisons could not be loaded: {errText(advQ.error)}
        </div>
      )}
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
  const chart = useMemo(() => {
    if (!profQ.data) return null;
    try {
      return { data: adaptMissingBars(profQ.data), error: null as string | null };
    } catch (error) {
      return { data: null, error: errText(error) };
    }
  }, [profQ.data]);

  if (!activeDatasetId) return <HonestStateCard title="Missing-Value Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  if (profQ.isError) return <HonestStateCard title="Missing-Value Intelligence" status="error" reason={`Could not load missingness: ${errText(profQ.error)}`} actionLabel="Retry" onAction={() => profQ.refetch()} />;
  if (!profQ.data) return <div className="diq-card">Loading missingness profile...</div>;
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

      {chart && (
        <HorizontalBarChart
          data={chart.data ?? { bars: [], valueLabel: 'Missing percentage of rows', unit: 'percent' }}
          title="Missing Percentage by Column"
          chartId="missing-by-column"
          datasetId={`${activeDatasetId}:${activeVersionId ?? 'active'}`}
          sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/profiling`}
          description="Missing share of rows for each column, colored by the backend severity level."
          measurement="Missing rows divided by total rows for every profiled column."
          interpretation="Longer bars mark columns with more missing values. Severity labels and recommended actions come from the backend missing-value profile."
          importance="Columns with high missingness weaken statistical tests, ML models, and decision simulations."
          threshold="Columns with substantial missingness should be reviewed before analysis. Use the table under Data table for exact counts and recommendations."
          error={chart?.error ?? null}
          loading={profQ.isFetching && !profQ.data}
          onRetry={() => profQ.refetch()}
          sortable
          height={220}
        />
      )}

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
  const [maxColumns, setMaxColumns] = useState(10);
  const relQ = useQuery({
    queryKey: ['relationships', activeDatasetId, activeVersionId],
    queryFn: () => api.getRelationships(activeDatasetId!, undefined, activeVersionId),
    enabled: !!activeDatasetId,
  });

  const prepared = useMemo(() => {
    if (!relQ.data || (relQ.data as any).status === 'not_applicable') return null;
    try {
      const base = (relQ.data as any).base_relationships || {};
      const allNumeric: string[] = base.numeric_columns || [];
      const selected = allNumeric.slice(0, maxColumns);
      return {
        matrix: adaptCorrelationMatrix(relQ.data, selected, maxColumns),
        network: adaptRelationshipNetwork(relQ.data, 120),
        error: null as string | null,
      };
    } catch (error) {
      return { matrix: null, network: null, error: errText(error) };
    }
  }, [relQ.data, maxColumns]);

  if (!activeDatasetId) return <HonestStateCard title="Relationship Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  if (relQ.isError) return <HonestStateCard title="Relationship Intelligence" status="error" reason={`Could not load relationships: ${errText(relQ.error)}`} actionLabel="Retry" onAction={() => relQ.refetch()} />;
  const data: any = relQ.data;
  if (!data) return <div className="diq-card">Computing correlations, Cramér&apos;s V, and relationship network...</div>;
  if (data.status === 'not_applicable') return <HonestStateCard title="Relationship Intelligence" status="not_applicable" reason="Insufficient numeric/categorical columns for association analysis." />;
  if (prepared?.error) {
    return <HonestStateCard title="Relationship Intelligence" status="error" reason={`The relationship response could not be displayed: ${prepared.error}`} actionLabel="Retry" onAction={() => relQ.refetch()} />;
  }

  const base = data.base_relationships || {};
  const matrix = prepared?.matrix;
  const network = prepared?.network;
  const datasetKey = `${activeDatasetId}:${activeVersionId ?? 'active'}`;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Relationship & Feature Intelligence</h1>
        <p className="text-body-md text-light-on-surface-variant">
          {base.interpretation_warning || 'Association does not establish causation. FDR-adjusted p-values reported.'}
        </p>
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
        <article className="lg:col-span-7 flex flex-col gap-gutter-md">
          {matrix && matrix.allNumericColumns.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <label className="inline-flex items-center gap-1.5 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span>Columns in matrix</span>
                <select
                  aria-label="Maximum numeric columns shown in the correlation matrix"
                  value={maxColumns}
                  onChange={(event) => setMaxColumns(Number(event.target.value))}
                  className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-label-sm"
                >
                  {[6, 8, 10, 12].map((count) => (
                    <option key={count} value={count} disabled={count > matrix.allNumericColumns.length && count !== 10}>
                      Top {Math.min(count, matrix.allNumericColumns.length)}
                      {count > matrix.allNumericColumns.length ? ' (all)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {matrix && matrix.columns.length >= 2 ? (
            <CorrelationHeatmap
              data={matrix}
              title="Pearson Correlation Matrix (r)"
              chartId="correlation-matrix"
              datasetId={datasetKey}
              sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/relationships`}
              description="Signed Pearson correlation for each numeric column pair, with FDR-adjusted significance."
              measurement="Pearson linear correlation coefficient r in [−1, 1] for each pair, computed by the backend with Benjamini-Hochberg adjustment."
              interpretation="Blue cells are positive associations, teal cells are negative associations. Darker color means a stronger linear relationship. An asterisk marks FDR-adjusted p < the significance level."
              importance="A compact view of which features move together, which can reveal redundancy or candidate drivers."
              threshold="Correlation is not causation. Check the sample size, adjusted p-value, and whether the pair is statistically significant before acting."
              height={320}
              onSelectCell={(cell) => {
                const txt =
                  cell.coefficient === null
                    ? `${cell.row} × ${cell.column}: ${cell.reason ?? 'not available'}`
                    : `${cell.row} × ${cell.column}: r = ${cell.coefficient.toFixed(3)}, adj_p = ${cell.adjustedPValue !== null ? cell.adjustedPValue.toExponential(2) : 'Not available'} (${cell.strength ?? 'Not available'}, n=${cell.observations !== null ? cell.observations.toLocaleString() : 'Not available'})`;
                setSelectedPair(txt);
                setContextDetail({
                  title: `${cell.row} × ${cell.column}`,
                  subtitle: txt,
                  methodology: 'Pearson linear correlation with Benjamini-Hochberg FDR multiple-testing correction.',
                  evidence: [
                    cell.reason ?? `Coefficient ${cell.coefficient !== null ? cell.coefficient.toFixed(4) : 'Not available'}; raw p-value ${cell.pValue !== null ? cell.pValue.toExponential(3) : 'Not available'}; observations ${cell.observations !== null ? cell.observations.toLocaleString() : 'Not available'}.`,
                    'Correlation measures linear co-movement only; never infer causation without controlled study.',
                  ],
                });
                setContextOpen(true);
              }}
            />
          ) : (
            <HonestStateCard title="Correlation Heatmap" status="not_applicable" reason="Fewer than 2 continuous numeric columns." />
          )}
          <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant font-mono text-mono-sm" aria-live="polite">
            {selectedPair}
          </div>
        </article>

        <article className="lg:col-span-5 flex flex-col gap-gutter-md">
          {network && network.nodes.length >= 2 && network.edges.length > 0 ? (
            <RelationshipNetworkChart
              data={network}
              title="Feature Relationship Network"
              chartId="relationship-network"
              datasetId={datasetKey}
              sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/relationships`}
              description="Nodes are numeric and categorical features; edges are associations retained by the backend."
              measurement="Edge thickness follows association weight. Solid edges are numeric correlations; dashed edges are categorical or mixed associations."
              interpretation="Hover or focus a node to list its strongest connections. Hover an edge to read its signed value, weight, and p-value. Drag to pan and use the zoom controls to inspect dense areas."
              importance="Shows clusters of related features and isolated features at a glance."
              threshold="Edges are screened by the backend. Absence of an edge does not prove independence."
              height={340}
            />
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
  const prepared = useMemo(() => {
    if (!tempQ.data) return null;
    try {
      return { data: adaptTemporalSeries(tempQ.data, 360), error: null as string | null };
    } catch (error) {
      return { data: null, error: errText(error) };
    }
  }, [tempQ.data]);

  if (!activeDatasetId) return <HonestStateCard title="Temporal Intelligence" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  if (tempQ.isError) return <HonestStateCard title="Temporal Intelligence" status="error" reason={`Could not load temporal analysis: ${errText(tempQ.error)}`} actionLabel="Retry" onAction={() => tempQ.refetch()} />;
  const data: any = tempQ.data;
  if (!data) return <div className="diq-card">Analyzing temporal patterns...</div>;
  if (data.status === 'not_applicable' || data.status === 'insufficient_data') {
    return <HonestStateCard title="Temporal Intelligence" status={data.status} reason={data.reason} />;
  }
  if (prepared?.error || !prepared?.data) {
    return <HonestStateCard title="Temporal Intelligence" status="error" reason={`The temporal response could not be displayed: ${prepared?.error ?? 'No points available.'}`} actionLabel="Retry" onAction={() => tempQ.refetch()} />;
  }

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">Temporal Intelligence ({data.metric_label})</h1>
          <p className="text-body-md text-light-on-surface-variant">
            Date column: <span className="font-mono">{data.date_column}</span> · Trend: {data.trend?.direction ?? 'Not available'} (p={data.trend?.p_value ?? 'Not available'}) · Change-point:{' '}
            {data.change_point?.timestamp ?? 'Not detected'}
          </p>
        </div>
        <StatusBadge status={data.forecasting_readiness?.status} text={`Forecasting: ${data.forecasting_readiness?.status ?? 'Not available'}`} />
      </div>

      <TemporalSeriesChart
        data={prepared.data}
        title="Temporal Series & Rolling Trend"
        chartId="temporal-series"
        datasetId={activeDatasetId}
        sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/temporal`}
        description="Observed values, backend rolling mean, and detected change point over time."
        measurement="Observed metric value per period, with the rolling mean and OLS trend computed by the backend."
        interpretation="Solid blue is the observed series. Teal is the rolling mean. The dashed vertical line marks the detected change point. Drag the brush handles under the chart to zoom into a time window."
        importance="Reveals level shifts, trend direction, and seasonality that summary statistics can hide."
        threshold="Check the forecast readiness badge and the trend p-value before treating the trend as reliable. Short or irregular series can make trend and change-point estimates unstable."
        height={340}
      />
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
  const [diagError, setDiagError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const prepared = useMemo(() => {
    if (!diagRes) return null;
    try {
      return {
        segments: adaptSegmentDrivers(diagRes),
        numeric: adaptNumericDrivers(diagRes, 8),
        error: null as string | null,
      };
    } catch (error) {
      return { segments: null, numeric: null, error: errText(error) };
    }
  }, [diagRes]);

  if (!activeDatasetId) return <HonestStateCard title="Diagnostic Root-Cause" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const cols = profQ.data?.modules?.structural?.result?.columns || [];
  const numCols = cols.filter((c: any) => ['integer', 'float'].includes(c.detected_type)).map((c: any) => c.column_name);
  const catCols = cols.filter((c: any) => !['integer', 'float'].includes(c.detected_type)).map((c: any) => c.column_name);

  const runDiag = async () => {
    const m = metricCol || numCols[0];
    if (!m) return;
    setRunning(true);
    setDiagError(null);
    try {
      const res = await api.runDiagnostics(activeDatasetId, { metric_column: m, dimension_column: dimCol || undefined });
      setDiagRes(res);
    } catch (err: any) {
      setDiagError(err?.message || 'Diagnostic analysis failed.');
      pushToast('error', err?.message || 'Diagnostic analysis failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Diagnostic & Root-Cause Intelligence</h1>
        <p className="text-body-md text-light-on-surface-variant">Decompose metric variation across segments and numeric drivers without conflating correlation with causation.</p>
      </div>
      <div className="diq-card flex flex-wrap items-center gap-gutter-md">
        <select value={metricCol || numCols[0] || ''} onChange={(e) => setMetricCol(e.target.value)} aria-label="Metric column" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          {numCols.map((c: string) => <option key={c} value={c}>Metric: {c}</option>)}
        </select>
        <select value={dimCol} onChange={(e) => setDimCol(e.target.value)} aria-label="Segment dimension" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          <option value="">Auto-select Segment Dimension</option>
          {catCols.map((c: string) => <option key={c} value={c}>Segment: {c}</option>)}
        </select>
        <button type="button" onClick={runDiag} disabled={running} className="diq-btn-primary disabled:opacity-60">
          {running ? 'Running Driver Analysis...' : 'Run Driver Analysis'}
        </button>
      </div>

      {diagError && (
        <div className="diq-card border-light-error text-body-sm" role="alert">
          <p className="text-light-error">{diagError}</p>
          <button type="button" onClick={runDiag} className="diq-btn-secondary mt-2">Retry</button>
        </div>
      )}

      {diagRes && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
          <article className="lg:col-span-5 diq-card flex flex-col gap-gutter-md">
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
          <div className="lg:col-span-7 flex flex-col gap-gutter-lg min-w-0">
            {prepared?.error ? (
              <div className="diq-card text-body-sm text-light-error" role="alert">Driver chart data could not be read: {prepared.error}</div>
            ) : (
              <>
                <HorizontalBarChart
                  data={prepared?.segments ?? { bars: [], valueLabel: 'Difference from global mean' }}
                  title={`Segment Mean vs Global Mean (${diagRes.dimension_column ?? 'segment'})`}
                  chartId="diagnostic-segment-drivers"
                  datasetId={`${activeDatasetId}:${metricCol || numCols[0] || ''}:${dimCol || 'auto'}`}
                  sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/diagnostics`}
                  description="Difference between each segment mean and the overall global mean for the selected metric."
                  measurement={`Segment mean of ${metricCol || numCols[0]} minus the global mean.`}
                  interpretation="Bars to the right of the zero line are above the global mean; bars to the left are below. Hover or focus a bar for count, share, and segment sum."
                  importance="Identifies which segments pull the metric up or down the most."
                  threshold="Segment differences are descriptive, not causal. Check segment counts and the epistemic findings before acting."
                  sortable
                  emptyMessage="No segment breakdown is available for the selected dimension."
                  height={220}
                />
                <HorizontalBarChart
                  data={prepared?.numeric ?? { bars: [], valueLabel: 'Pearson correlation with metric' }}
                  title="Numeric Drivers (Pearson r with Metric)"
                  chartId="diagnostic-numeric-drivers"
                  datasetId={`${activeDatasetId}:${metricCol || numCols[0] || ''}:${dimCol || 'auto'}`}
                  sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/diagnostics`}
                  description="Pearson correlation between each numeric feature and the selected metric."
                  measurement={`Pearson correlation coefficient r between each numeric column and ${metricCol || numCols[0]}.`}
                  interpretation="Values near +1 or −1 indicate a stronger linear association. The dashed line marks r = 0 (no linear association)."
                  importance="Highlights linear candidate drivers for deeper investigation."
                  threshold="Correlation does not prove causation, and non-linear relationships can have r near zero. Check sample size and the epistemic findings."
                  sortable
                  emptyMessage="No numeric driver correlations are available."
                  height={220}
                />
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
