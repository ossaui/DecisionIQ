'use client';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EChartBox } from '@/components/charts/EChartBox';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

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
      pushToast('error', err.message);
    }
  };

  const runTrain = async () => {
    const t = targetCol || cols[cols.length - 1];
    if (!t) return;
    setTraining(true);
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
      pushToast('error', err.message);
    } finally {
      setTraining(false);
    }
  };

  const runClustering = async () => {
    try {
      const res = await api.runUnsupervised(activeDatasetId, { n_clusters: 4 });
      setUnsupRes(res);
      pushToast('success', 'Unsupervised K-Means, DBSCAN & PCA completed.');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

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
          <select value={targetCol || cols[cols.length - 1] || ''} onChange={(e) => setTargetCol(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
            {cols.map((c: string) => <option key={c} value={c}>Target: {c}</option>)}
          </select>
          <select value={dateCol} onChange={(e) => setDateCol(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
            <option value="">No temporal split column</option>
            {cols.map((c: string) => <option key={c} value={c}>Time split: {c}</option>)}
          </select>
          <select value={objective} onChange={(e) => setObjective(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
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

          <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
            <article className="lg:col-span-6 diq-card">
              <h2 className="font-title text-title-md mb-2">Feature Importance ({activeML.best_model})</h2>
              {activeML.feature_importance?.length > 0 ? (
                <EChartBox
                  option={{
                    tooltip: { trigger: 'axis' },
                    grid: { left: 150, right: 20, top: 10, bottom: 25 },
                    xAxis: { type: 'value' },
                    yAxis: { type: 'category', data: activeML.feature_importance.slice(0, 10).map((f: any) => f.feature).reverse() },
                    series: [{ type: 'bar', data: activeML.feature_importance.slice(0, 10).map((f: any) => f.importance).reverse(), itemStyle: { color: '#0032C7' } }],
                  }}
                  height={260}
                  title="Feature Importance"
                />
              ) : (
                <p className="text-body-sm text-light-on-surface-variant">Model does not expose native feature importance; check Explainability tab.</p>
              )}
            </article>

            <article className="lg:col-span-6 diq-card">
              <h2 className="font-title text-title-md mb-2">
                {activeML.diagnostics?.roc_curve ? 'ROC Curve (Held-Out Test)' : 'Evaluation Diagnostics'}
              </h2>
              {activeML.diagnostics?.roc_curve ? (
                <EChartBox
                  option={{
                    tooltip: { trigger: 'axis' },
                    xAxis: { type: 'value', name: 'FPR', min: 0, max: 1 },
                    yAxis: { type: 'value', name: 'TPR', min: 0, max: 1 },
                    series: [
                      { type: 'line', name: 'Model', data: activeML.diagnostics.roc_curve.map((p: any) => [p.fpr, p.tpr]), lineStyle: { color: '#0032C7', width: 2.5 } },
                      { type: 'line', name: 'Random', data: [[0, 0], [1, 1]], lineStyle: { type: 'dashed', color: '#747688' } },
                    ],
                  }}
                  height={260}
                  title="ROC Curve"
                />
              ) : activeML.diagnostics?.residual_sample ? (
                <EChartBox
                  option={{
                    tooltip: {},
                    xAxis: { type: 'value', name: 'Actual' },
                    yAxis: { type: 'value', name: 'Predicted' },
                    series: [{ type: 'scatter', data: activeML.diagnostics.residual_sample.map((r: any) => [r.actual, r.predicted]), itemStyle: { color: '#006A61' } }],
                  }}
                  height={260}
                  title="Actual vs Predicted"
                />
              ) : (
                <pre className="font-mono text-mono-sm overflow-auto">{JSON.stringify(activeML.diagnostics, null, 2)}</pre>
              )}
            </article>
          </section>
        </>
      )}

      {/* Unsupervised PCA & Clusters */}
      {unsupRes?.status === 'completed' && (
        <section className="diq-card grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg">
          <div className="lg:col-span-6">
            <h2 className="font-title text-title-md mb-2">PCA Projection & K-Means Clusters (k={unsupRes.kmeans.n_clusters})</h2>
            <EChartBox
              option={{
                tooltip: {},
                xAxis: { type: 'value', name: 'PC1' },
                yAxis: { type: 'value', name: 'PC2' },
                series: [{
                  type: 'scatter',
                  data: unsupRes.pca.projection_sample.map((p: any) => ({ value: [p.pc1, p.pc2], itemStyle: { color: ['#0032C7', '#006A61', '#B45309', '#892100'][p.cluster % 4] } })),
                }],
              }}
              height={260}
              title="PCA Clusters"
            />
          </div>
          <div className="lg:col-span-6 flex flex-col gap-2">
            <h3 className="font-title text-title-md">Cluster Profiles</h3>
            {unsupRes.kmeans.cluster_profiles.map((c: any) => (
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

  if (!activeDatasetId) return <HonestStateCard title="Forecasting" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const cols = profQ.data?.modules?.structural?.result?.columns || [];
  const dtCols = profQ.data?.modules?.temporal?.result?.date_columns || cols.filter((c: any) => c.detected_type === 'datetime').map((c: any) => c.column_name);
  const numCols = cols.filter((c: any) => ['integer', 'float'].includes(c.detected_type)).map((c: any) => c.column_name);

  if (dtCols.length === 0) {
    return <HonestStateCard title="Time-Series Forecasting" status="not_applicable" reason="No datetime column detected in the active dataset. Forecasting cannot fabricate a time index." />;
  }

  const runForecast = async () => {
    const dc = dateCol || dtCols[0];
    try {
      const res = await api.runForecast(activeDatasetId, { date_column: dc, value_column: valCol || undefined, freq, horizon });
      setFcRes(res);
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Time-Series Forecasting & Backtesting</h1>
        <p className="text-body-md text-light-on-surface-variant">Compare Seasonal Naive, Holt-Winters, ARIMA, and Causal ML Lag models with 80%/95% intervals.</p>
      </div>
      <div className="diq-card flex flex-wrap items-center gap-gutter-md">
        <select value={dateCol || dtCols[0]} onChange={(e) => setDateCol(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          {dtCols.map((c: string) => <option key={c} value={c}>Date: {c}</option>)}
        </select>
        <select value={valCol} onChange={(e) => setValCol(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          <option value="">Count of records</option>
          {numCols.map((c: string) => <option key={c} value={c}>Sum({c})</option>)}
        </select>
        <select value={freq} onChange={(e) => setFreq(e.target.value)} className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
          <option value="D">Daily (D)</option>
          <option value="W">Weekly (W)</option>
          <option value="ME">Monthly (ME)</option>
        </select>
        <input type="number" value={horizon} min={3} max={60} onChange={(e) => setHorizon(Number(e.target.value))} className="w-24 px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm" />
        <button type="button" onClick={runForecast} className="diq-btn-primary">Run Backtest & Forecast</button>
      </div>

      {fcRes && fcRes.status !== 'completed' && <HonestStateCard title="Forecasting Status" status={fcRes.status} reason={fcRes.reason} />}
      {fcRes?.status === 'completed' && (
        <section className="diq-card flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md">Forecast ({fcRes.target_label}) · Best Model: {fcRes.best_model}</h2>
            <span className="font-mono text-mono-sm">RMSE: {fcRes.models[0]?.backtest_metrics?.rmse}</span>
          </div>
          <EChartBox
            option={{
              tooltip: { trigger: 'axis' },
              legend: { data: ['History', 'Forecast', 'Upper 95%', 'Lower 95%'] },
              xAxis: { type: 'category', data: [...fcRes.history.map((h: any) => h.timestamp), ...fcRes.forecast.map((f: any) => f.timestamp)] },
              yAxis: { type: 'value' },
              series: [
                { name: 'History', type: 'line', data: [...fcRes.history.map((h: any) => h.actual), ...fcRes.forecast.map(() => null)], lineStyle: { color: '#0032C7' } },
                { name: 'Forecast', type: 'line', data: [...fcRes.history.map(() => null), ...fcRes.forecast.map((f: any) => f.forecast)], lineStyle: { color: '#006A61', width: 2.5 } },
                { name: 'Upper 95%', type: 'line', data: [...fcRes.history.map(() => null), ...fcRes.forecast.map((f: any) => f.upper_95)], lineStyle: { type: 'dashed', color: '#86F2E4' } },
                { name: 'Lower 95%', type: 'line', data: [...fcRes.history.map(() => null), ...fcRes.forecast.map((f: any) => f.lower_95)], lineStyle: { type: 'dashed', color: '#86F2E4' } },
              ],
            }}
            height={340}
            title="Time-Series Forecast"
          />
          <p className="text-body-sm text-light-on-surface-variant">{fcRes.limitations}</p>
        </section>
      )}
    </div>
  );
};

export const ExplainabilityPage: React.FC = () => {
  const { activeDatasetId, setPage } = useWorkspace();
  const [rowIndex, setRowIndex] = useState(0);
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
  const data = expQ.data;
  const card = mlQ.data?.[0]?.payload?.model_card;

  if (!data || data.status !== 'completed') {
    return <HonestStateCard title="Explainable AI & Model Card" status="not_applicable" reason={data?.reason || 'Train a model in ML Studio first.'} actionLabel="Go to ML Studio" onAction={() => setPage('ml_studio')} />;
  }

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-headline text-headline-lg">Explainable AI & Model Reliability Card</h1>
          <p className="text-body-md text-light-on-surface-variant">Permutation importance, 1D partial dependence, local row explanation, and documented Model Card.</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-label-md font-label">Inspect Test Row #</label>
          <input type="number" min={0} value={rowIndex} onChange={(e) => setRowIndex(Math.max(0, Number(e.target.value)))} className="w-24 px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm" />
        </div>
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
        <article className="lg:col-span-6 diq-card">
          <h2 className="font-title text-title-md mb-2">Global Permutation Importance</h2>
          <EChartBox
            option={{
              tooltip: { trigger: 'axis' },
              grid: { left: 140, right: 20, top: 10, bottom: 25 },
              xAxis: { type: 'value' },
              yAxis: { type: 'category', data: data.permutation_importance.slice(0, 10).map((d: any) => d.feature).reverse() },
              series: [{ type: 'bar', data: data.permutation_importance.slice(0, 10).map((d: any) => d.importance_mean).reverse(), itemStyle: { color: '#006A61' } }],
            }}
            height={260}
            title="Permutation Importance"
          />
        </article>

        <article className="lg:col-span-6 diq-card flex flex-col gap-gutter-sm">
          <h2 className="font-title text-title-md">Local Prediction Explanation (Row #{data.local_explanation.test_row_index})</h2>
          <div className="font-mono text-mono-sm">
            Baseline: {data.local_explanation.baseline_expected_prediction} → Row Pred: {data.local_explanation.row_prediction} (Actual: {data.local_explanation.actual_target})
          </div>
          <div className="divide-y divide-light-outline-variant/60">
            {data.local_explanation.top_contributions.slice(0, 7).map((c: any) => (
              <div key={c.feature} className="py-1.5 flex items-center justify-between text-body-sm">
                <span className="font-mono">{c.feature} = {c.observed_value ?? 'Null'}</span>
                <span className={`font-mono tabular-nums ${c.contribution >= 0 ? 'text-light-primary' : 'text-light-error'}`}>
                  {c.contribution >= 0 ? `+${c.contribution}` : c.contribution}
                </span>
              </div>
            ))}
          </div>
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
