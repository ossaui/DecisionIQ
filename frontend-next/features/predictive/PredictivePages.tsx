'use client';
import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { HorizontalBarChart } from '@/components/visualizations/statistical/HorizontalBarChart';
import { adaptFeatureImportance, adaptForecast, adaptLocalContributions, adaptPcaScatter, adaptPermutationImportance, adaptResidualScatter, adaptRocCurve } from '@/lib/visualizations/adapters';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

const RocCurveChart = dynamic(() => import('@/components/visualizations/statistical/RocCurveChart').then((mod) => mod.RocCurveChart), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[260px] w-full" aria-hidden="true" />,
});
const ScatterPlot = dynamic(() => import('@/components/visualizations/statistical/ScatterPlot').then((mod) => mod.ScatterPlot), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[260px] w-full" aria-hidden="true" />,
});
const ForecastChart = dynamic(() => import('@/components/visualizations/statistical/ForecastChart').then((mod) => mod.ForecastChart), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[340px] w-full" aria-hidden="true" />,
});

function errText(error: unknown): string {
  return error instanceof Error ? error.message : 'The server response could not be read.';
}

function safeAdapt<T>(fn: () => T): { data: T | null; error: string | null } {
  try {
    return { data: fn(), error: null };
  } catch (error) {
    return { data: null, error: errText(error) };
  }
}

export const MLStudioPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, pushToast, setPage } = useWorkspace();
  const profQ = useQuery({
    queryKey: ['profiling', activeDatasetId, activeVersionId],
    queryFn: () => api.getProfiling(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });
  const expQ = useQuery({
    queryKey: ['experiments', activeDatasetId],
    queryFn: () => api.listExperiments(activeDatasetId!),
    enabled: !!activeDatasetId,
  });

  const [targetCol, setTargetCol] = useState('');
  const [dateCol, setDateCol] = useState('');
  const [objective, setObjective] = useState('balanced');
  const [excluded, setExcluded] = useState('');
  const [feasibility, setFeasibility] = useState<any>(null);
  const [training, setTraining] = useState(false);
  const [mlResult, setMlResult] = useState<any>(null);
  const [unsupRes, setUnsupRes] = useState<any>(null);
  const [mlError, setMlError] = useState<string | null>(null);
  const [unsupError, setUnsupError] = useState<string | null>(null);

  useEffect(() => {
    setMlResult(null);
    setUnsupRes(null);
    setFeasibility(null);
    setMlError(null);
    setUnsupError(null);
    setTargetCol('');
    setDateCol('');
  }, [activeDatasetId]);

  if (!activeDatasetId) return <HonestStateCard title="ML Studio" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const cols = (profQ.data?.modules?.structural?.result?.columns || []).map((c: any) => c.column_name);
  const latestSaved = expQ.data?.[0]?.payload;
  const activeML = mlResult || latestSaved;

  const checkFeasibility = async () => {
    const t = targetCol || cols[cols.length - 1];
    if (!t) return;
    try {
      const res = await api.checkMLFeasibility(activeDatasetId, t, dateCol || undefined);
      setFeasibility(res);
    } catch (err: any) {
      pushToast('error', err?.message || 'Feasibility check failed.');
    }
  };

  const runTrain = async () => {
    const t = targetCol || cols[cols.length - 1];
    if (!t) return;
    setTraining(true);
    setMlError(null);
    try {
      const res = await api.trainML(activeDatasetId, {
        target_column: t,
        date_column: dateCol || null,
        business_objective: objective,
        excluded_columns: excluded.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setMlResult(res);
      await expQ.refetch();
      pushToast(res.status === 'completed' ? 'success' : 'info', res.status === 'completed' ? `Trained ${res.best_model}` : 'Target not suitable for supervised ML.');
    } catch (err: any) {
      setMlError(err?.message || 'Model training failed.');
      pushToast('error', err?.message || 'Model training failed.');
    } finally {
      setTraining(false);
    }
  };

  const runClustering = async () => {
    setUnsupError(null);
    try {
      const res = await api.runUnsupervised(activeDatasetId, { n_clusters: 4 });
      setUnsupRes(res);
      pushToast('success', 'Unsupervised K-Means, DBSCAN & PCA completed.');
    } catch (err: any) {
      setUnsupError(err?.message || 'Unsupervised analysis failed.');
      pushToast('error', err?.message || 'Unsupervised analysis failed.');
    }
  };

  const activeDatasetKey = `${activeDatasetId}:${activeVersionId ?? 'active'}`;
  const importance = activeML?.status === 'completed' && activeML.feature_importance?.length > 0 ? safeAdapt(() => adaptFeatureImportance(activeML.feature_importance, { limit: 10, valueLabel: 'Feature importance' })) : null;
  const roc = activeML?.status === 'completed' && activeML.diagnostics?.roc_curve ? safeAdapt(() => adaptRocCurve(activeML.diagnostics, activeML.model_card)) : null;
  const residual = activeML?.status === 'completed' && activeML.diagnostics?.residual_sample ? safeAdapt(() => adaptResidualScatter(activeML.diagnostics, activeML?.leaderboard?.[0]?.test_metrics?.n_test ?? null)) : null;
  const pca = unsupRes?.status === 'completed' && unsupRes.pca?.projection_sample ? safeAdapt(() => adaptPcaScatter(unsupRes)) : null;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Machine Learning Studio & Model Benchmarking</h1>
        <p className="text-body-md text-light-on-surface-variant">
          Leak-free preprocessing pipelines, feasibility & leakage gates, baseline comparisons, and Model Cards.
        </p>
      </div>

      {/* Controls */}
      <section className="diq-card flex flex-col gap-gutter-md">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-gutter-md">
          <select value={targetCol || cols[cols.length - 1] || ''} onChange={(e) => setTargetCol(e.target.value)} aria-label="Target column" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
            {cols.map((c: string) => <option key={c} value={c}>Target: {c}</option>)}
          </select>
          <select value={dateCol} onChange={(e) => setDateCol(e.target.value)} aria-label="Time split column" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
            <option value="">No temporal split column</option>
            {cols.map((c: string) => <option key={c} value={c}>Time split: {c}</option>)}
          </select>
          <select value={objective} onChange={(e) => setObjective(e.target.value)} aria-label="Business objective" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
            <option value="balanced">Objective: Balanced (F1 / PR-AUC / R²)</option>
            <option value="recall_priority">Objective: High Recall (Catch Failures/Churn)</option>
            <option value="precision_priority">Objective: High Precision (Low False Positives)</option>
          </select>
          <input
            value={excluded}
            onChange={(e) => setExcluded(e.target.value)}
            placeholder="Exclude leakage cols (comma-sep)"
            className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm"
          />
        </div>
        <div className="flex flex-wrap gap-gutter-sm">
          <button type="button" onClick={checkFeasibility} className="diq-btn-secondary">Check ML Feasibility</button>
          <button type="button" onClick={runTrain} disabled={training} className="diq-btn-primary">
            {training ? 'Training Benchmark...' : 'Train & Benchmark Models'}
          </button>
          <button type="button" onClick={runClustering} className="diq-btn-secondary">Run Unsupervised Segmentation (K-Means + PCA)</button>
        </div>

        {mlError && (
          <div role="alert" className="text-body-sm text-light-error flex items-center justify-between gap-2">
            <span>Training error: {mlError}</span>
            <button type="button" onClick={runTrain} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
          </div>
        )}
        {unsupError && (
          <div role="alert" className="text-body-sm text-light-error flex items-center justify-between gap-2">
            <span>Unsupervised error: {unsupError}</span>
            <button type="button" onClick={runClustering} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
          </div>
        )}

        {feasibility && (
          <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md">Feasibility Assessment: {feasibility.task_type}</span>
              <StatusBadge status={feasibility.status} />
            </div>
            {(feasibility.blockers || []).map((b: string, i: number) => <p key={i} className="text-body-sm text-light-error">{b}</p>)}
            {(feasibility.warnings || []).map((w: string, i: number) => <p key={i} className="text-body-sm text-warning">{w}</p>)}
          </div>
        )}
      </section>

      {/* Leaderboard & Evaluation */}
      {activeML?.status === 'completed' && (
        <>
          <section className="diq-card overflow-x-auto">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-title text-title-md">Model Leaderboard · Target: {activeML.target_column} ({activeML.split_strategy})</h2>
              <StatusBadge status="completed" text={`Winner: ${activeML.best_model}`} />
            </div>
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
                <tr>
                  <th className="px-3 py-2 text-label-md">Model</th>
                  <th className="px-3 py-2 text-label-md text-right">Selection Score</th>
                  <th className="px-3 py-2 text-label-md">Test Metrics</th>
                  <th className="px-3 py-2 text-label-md text-right">Train Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/60 font-mono text-mono-sm">
                {(activeML.leaderboard || []).map((m: any) => (
                  <tr key={m.model_name}>
                    <td className="px-3 py-2 font-semibold">{m.model_name}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-light-primary">{m.selection_score}</td>
                    <td className="px-3 py-2">{Object.entries(m.test_metrics).map(([k, v]) => `${k}=${v}`).join(' · ')}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{m.training_seconds}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl min-w-0">
            <article className="lg:col-span-6 min-w-0">
              {importance?.data && importance.data.bars.length > 0 ? (
                <HorizontalBarChart
                  data={importance.data}
                  title={`Feature Importance (${activeML.best_model})`}
                  chartId="ml-feature-importance"
                  datasetId={activeDatasetKey}
                  sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/ml`}
                  description="Top feature importances reported by the trained model, sorted largest first."
                  measurement="Importance value reported by the model (for example impurity or coefficient magnitude, depending on model type)."
                  interpretation="Longer bars mean the feature contributes more to the model's fitted structure. Values are relative to this model and this split."
                  importance="Shows which features the winning model relies on most."
                  threshold="Importance does not show direction or causation. Check permutation importance on the Explainability page for a model-agnostic view."
                  error={importance.error}
                  emptyMessage="Model does not expose native feature importance; check the Explainability page."
                  sortable
                  height={230}
                />
              ) : (
                <div className="diq-card">
                  <h2 className="font-title text-title-md mb-2">Feature Importance ({activeML.best_model})</h2>
                  <p className="text-body-sm text-light-on-surface-variant">
                    {importance?.error ? `Feature importance data could not be read: ${importance.error}` : 'Model does not expose native feature importance; check Explainability tab.'}
                  </p>
                </div>
              )}
            </article>

            <article className="lg:col-span-6 min-w-0">
              {roc?.data ? (
                <RocCurveChart
                  data={roc.data}
                  title="ROC Curve (Held-Out Test)"
                  chartId="ml-roc-curve"
                  datasetId={activeDatasetKey}
                  sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/ml/train`}
                  description="True positive rate against false positive rate on the held-out test split."
                  height={230}
                />
              ) : residual?.data ? (
                <ScatterPlot
                  data={residual.data}
                  title="Actual vs Predicted"
                  chartId="ml-residual-scatter"
                  datasetId={activeDatasetKey}
                  sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/ml/train`}
                  description="Held-out test rows: actual target values against model predictions."
                  measurement="Each point is one held-out test row. X is the actual target value and Y is the predicted value."
                  interpretation="Points close to the dashed diagonal are accurate predictions. Points far from the diagonal are large errors."
                  importance="Reveals systematic over- or under-prediction and whether errors grow at extreme values."
                  threshold="The backend returns at most the first 100 held-out rows for display. Model metrics use the full test split."
                  height={230}
                />
              ) : (
                <div className="diq-card">
                  <h2 className="font-title text-title-md mb-2">Evaluation Diagnostics</h2>
                  {roc?.error || residual?.error ? (
                    <p className="text-body-sm text-light-error" role="alert">Diagnostics could not be read: {roc?.error || residual?.error}</p>
                  ) : (
                    <pre className="font-mono text-mono-sm overflow-auto">{JSON.stringify(activeML.diagnostics, null, 2)}</pre>
                  )}
                </div>
              )}
            </article>
          </section>
        </>
      )}

      {/* Unsupervised PCA & Clusters */}
      {unsupRes?.status === 'completed' && (
        <section className="diq-card grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg min-w-0">
          <div className="lg:col-span-7 min-w-0">
            {pca?.data ? (
              <ScatterPlot
                data={pca.data}
                title={`PCA Projection & K-Means Clusters (k=${unsupRes.kmeans?.n_clusters ?? 'n/a'})`}
                chartId="ml-pca-scatter"
                datasetId={activeDatasetKey}
                sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/ml/unsupervised`}
                description="First two principal components of the clustered rows, colored and shaped by K-Means cluster."
                measurement="Each point is one clustered row placed at its PC1 and PC2 coordinates from the backend PCA projection."
                interpretation="Points close together have similar feature profiles. Different colors and marker shapes mark K-Means clusters. Use the data table for exact coordinates and cluster labels."
                importance="Shows whether clusters separate in the main directions of variance and highlights outliers outside the main groups."
                threshold="The backend returns at most the first 300 clustered rows for this plot. Cluster profiles use all clustered rows."
                height={260}
              />
            ) : (
              <div className="text-body-sm text-light-error" role="alert">
                PCA data could not be read: {pca?.error ?? 'No projection sample returned.'}
              </div>
            )}
          </div>
          <div className="lg:col-span-5 flex flex-col gap-2">
            <h3 className="font-title text-title-md">Cluster Profiles</h3>
            {(unsupRes.kmeans?.cluster_profiles || []).map((c: any) => (
              <div key={c.cluster_id} className="p-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container text-body-sm">
                <span className="font-mono font-semibold">Cluster {c.cluster_id}</span> · {c.size.toLocaleString()} rows ({c.share_pct}%)
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export const ForecastingPage: React.FC = () => {
  const { activeDatasetId, activeVersionId, pushToast, setPage } = useWorkspace();
  const profQ = useQuery({
    queryKey: ['profiling', activeDatasetId, activeVersionId],
    queryFn: () => api.getProfiling(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });
  const [dateCol, setDateCol] = useState('');
  const [valCol, setValCol] = useState('');
  const [freq, setFreq] = useState('D');
  const [horizon, setHorizon] = useState(14);
  const [fcRes, setFcRes] = useState<any>(null);
  const [fcError, setFcError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setFcRes(null);
    setFcError(null);
    setDateCol('');
    setValCol('');
  }, [activeDatasetId]);

  if (!activeDatasetId) return <HonestStateCard title="Forecasting" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const cols = profQ.data?.modules?.structural?.result?.columns || [];
  const dtCols = profQ.data?.modules?.temporal?.result?.date_columns || cols.filter((c: any) => c.detected_type === 'datetime').map((c: any) => c.column_name);
  const numCols = cols.filter((c: any) => ['integer', 'float'].includes(c.detected_type)).map((c: any) => c.column_name);

  if (dtCols.length === 0) {
    return <HonestStateCard title="Time-Series Forecasting" status="not_applicable" reason="No datetime column detected in the active dataset. Forecasting cannot fabricate a time index." />;
  }

  const runForecast = async () => {
    const dc = dateCol || dtCols[0];
    setRunning(true);
    setFcError(null);
    try {
      const res = await api.runForecast(activeDatasetId, { date_column: dc, value_column: valCol || undefined, freq, horizon });
      setFcRes(res);
    } catch (err: any) {
      setFcError(err?.message || 'Forecast request failed.');
      pushToast('error', err?.message || 'Forecast request failed.');
    } finally {
      setRunning(false);
    }
  };

  const forecastChart = fcRes?.status === 'completed' ? safeAdapt(() => adaptForecast(fcRes)) : null;
  const datasetKey = `${activeDatasetId}:${dateCol || dtCols[0]}:${valCol || 'count'}:${freq}:${horizon}`;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Time-Series Forecasting & Backtesting</h1>
        <p className="text-body-md text-light-on-surface-variant">Compare Seasonal Naive, Holt-Winters, ARIMA, and Causal ML Lag models with 80%/95% intervals.</p>
      </div>
      <div className="diq-card flex flex-wrap items-center gap-gutter-md">
        <select value={dateCol || dtCols[0]} onChange={(e) => setDateCol(e.target.value)} aria-label="Date column" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          {dtCols.map((c: string) => <option key={c} value={c}>Date: {c}</option>)}
        </select>
        <select value={valCol} onChange={(e) => setValCol(e.target.value)} aria-label="Value column" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          <option value="">Count of records</option>
          {numCols.map((c: string) => <option key={c} value={c}>Sum({c})</option>)}
        </select>
        <select value={freq} onChange={(e) => setFreq(e.target.value)} aria-label="Frequency" className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          <option value="D">Daily (D)</option>
          <option value="W">Weekly (W)</option>
          <option value="ME">Monthly (ME)</option>
        </select>
        <input type="number" aria-label="Forecast horizon in periods" value={horizon} min={3} max={60} onChange={(e) => setHorizon(Number(e.target.value))} className="w-24 px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm" />
        <button type="button" onClick={runForecast} disabled={running} className="diq-btn-primary disabled:opacity-60">
          {running ? 'Running Backtest...' : 'Run Backtest & Forecast'}
        </button>
      </div>

      {fcError && (
        <div role="alert" className="diq-card text-body-sm text-light-error flex items-center justify-between gap-2">
          <span>Forecast error: {fcError}</span>
          <button type="button" onClick={runForecast} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
        </div>
      )}

      {fcRes && fcRes.status !== 'completed' && <HonestStateCard title="Forecasting Status" status={fcRes.status} reason={fcRes.reason} />}

      {fcRes?.status === 'completed' && (
        <section className="min-w-0">
          {forecastChart?.data ? (
            <ForecastChart
              data={forecastChart.data}
              title={`Forecast (${fcRes.target_label}) · Best Model: ${fcRes.best_model}`}
              chartId="forecast-series"
              datasetId={datasetKey}
              sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/forecast`}
              description="Backtested history, point forecast, and 80%/95% prediction intervals from the best backend model."
              measurement="History is the aggregated observed series. The forecast line and shaded bands show the backend point forecast and prediction intervals for the selected horizon."
              interpretation="The solid blue line is history. The teal line is the forecast. Darker and lighter bands are the 80% and 95% prediction intervals. Values are not shown beyond the selected horizon."
              importance="Shows the expected path and how uncertainty grows over the forecast horizon."
              threshold="Intervals widen with the horizon. Check the model limitations and backtest metrics in the data table before planning on the forecast."
              height={340}
            />
          ) : (
            <div className="diq-card text-body-sm text-light-error" role="alert">
              Forecast data could not be read: {forecastChart?.error ?? 'No forecast points returned.'}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export const ExplainabilityPage: React.FC = () => {
  const { activeDatasetId, setPage } = useWorkspace();
  const [rowIndex, setRowIndex] = useState(0);
  useEffect(() => {
    setRowIndex(0);
  }, [activeDatasetId]);
  const expQ = useQuery({
    queryKey: ['explainability', activeDatasetId, rowIndex],
    queryFn: () => api.getExplainability(activeDatasetId!, rowIndex),
    enabled: !!activeDatasetId,
  });
  const mlQ = useQuery({
    queryKey: ['experiments', activeDatasetId],
    queryFn: () => api.listExperiments(activeDatasetId!),
    enabled: !!activeDatasetId,
  });

  if (!activeDatasetId) return <HonestStateCard title="Explainability" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  if (expQ.isError) return <HonestStateCard title="Explainable AI & Model Card" status="error" reason={`Could not load explainability: ${errText(expQ.error)}`} actionLabel="Retry" onAction={() => expQ.refetch()} />;
  const data: any = expQ.data;
  const card = mlQ.data?.[0]?.payload?.model_card;

  if (!data || data.status !== 'completed') {
    return <HonestStateCard title="Explainable AI & Model Card" status="not_applicable" reason={data?.reason || 'Train a model in ML Studio first.'} actionLabel="Go to ML Studio" onAction={() => setPage('ml_studio')} />;
  }

  const datasetKey = `${activeDatasetId}:row-${data.local_explanation?.test_row_index ?? rowIndex}`;
  const globalChart = safeAdapt(() => adaptPermutationImportance(data, 10));
  const localChart = safeAdapt(() => adaptLocalContributions(data, 7));

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-headline text-headline-lg">Explainable AI & Model Reliability Card</h1>
          <p className="text-body-md text-light-on-surface-variant">Permutation importance, 1D partial dependence, local row explanation, and documented Model Card.</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-label-md font-label" htmlFor="explain-row-index">Inspect Test Row #</label>
          <input id="explain-row-index" type="number" min={0} value={rowIndex} onChange={(e) => setRowIndex(Math.max(0, Number(e.target.value)))} className="w-24 px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm" />
        </div>
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl min-w-0">
        <article className="lg:col-span-6 min-w-0">
          <HorizontalBarChart
            data={globalChart.data ?? { bars: [], valueLabel: 'Permutation importance (mean metric drop)' }}
            title="Global Permutation Importance"
            chartId="explain-permutation-importance"
            datasetId={activeDatasetId}
            sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/explainability`}
            description="Mean drop in the model metric when each feature is permuted, with the backend standard deviation as uncertainty."
            measurement="Permutation importance: mean decrease in test metric after shuffling one feature, averaged over backend repeats."
            interpretation="Longer bars mean the model depends more on that feature. The whisker marks ± one standard deviation across permutation repeats from the backend."
            importance="Model-agnostic view of which features drive predictive performance."
            threshold="Values near zero (or below zero) mean the feature adds little or noise. Correlated features can share importance."
            error={globalChart.error}
            sortable
            height={230}
          />
        </article>

        <article className="lg:col-span-6 min-w-0">
          <HorizontalBarChart
            data={localChart.data ?? { bars: [], valueLabel: 'Contribution to prediction' }}
            title={`Local Prediction Explanation (Row #${data.local_explanation?.test_row_index ?? rowIndex})`}
            chartId="explain-local-contributions"
            datasetId={datasetKey}
            sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/explainability`}
            description={`Feature contributions for one test row. Baseline expected prediction: ${data.local_explanation?.baseline_expected_prediction ?? 'Not available'} → row prediction: ${data.local_explanation?.row_prediction ?? 'Not available'} (actual: ${data.local_explanation?.actual_target ?? 'Not available'}).`}
            measurement="Signed contribution of each feature to this row's prediction relative to the baseline expected prediction."
            interpretation="Bars to the right (blue) push the prediction up; bars to the left (red) push it down. Feature labels include the observed value for this row."
            importance="Explains why one specific row received its prediction, which helps test whether the model uses sensible signals."
            threshold="Local contributions describe this model and this row only, not cause and effect. Change the row number to inspect another test row."
            error={localChart.error}
            emptyMessage="No local contribution details are available for this row."
            sortable
            height={230}
          />
        </article>
      </section>

      {card && (
        <section className="diq-card flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md">Model Card — {card.model_name} (v{card.model_version})</h2>
            <span className="font-mono text-mono-sm">{card.model_id}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md text-body-sm">
            <div><strong>Intended Use:</strong> {card.intended_use}</div>
            <div><strong>Methodology:</strong> {card.evaluation_methodology}</div>
            <div><strong>Recommended Conditions:</strong> {card.recommended_usage_conditions}</div>
            <div><strong>Limitations:</strong> {(card.limitations || []).join(' ')}</div>
          </div>
        </section>
      )}
    </div>
  );
};
