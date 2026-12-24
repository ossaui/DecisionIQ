'use client';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EChartBox } from '@/components/charts/EChartBox';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

export const DecisionStudioPage: React.FC = () => {
  const { activeDatasetId, pushToast, setPage } = useWorkspace();
  const isSupermarket = activeDatasetId === 'ds_demo_retail_supermarket_v1';
  const [demandPct, setDemandPct] = useState(10);
  const [pricePct, setPricePct] = useState(2);
  const [costPct, setCostPct] = useState(5);
  const [returnRedPct, setReturnRedPct] = useState(15);
  const [budget, setBudget] = useState(100000);
  const [simRes, setSimRes] = useState<any>(null);
  const [optRes, setOptRes] = useState<any>(null);

  if (!activeDatasetId) return <HonestStateCard title="Decision Studio" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const runSimulation = async () => {
    try {
      const res = await api.simulateDecision(activeDatasetId, {
        demand_change_pct: demandPct,
        price_change_pct: pricePct,
        cost_change_pct: costPct,
        return_reduction_pct: isSupermarket ? 0 : returnRedPct,
        budget_limit: budget,
      });
      setSimRes(res);
      pushToast('success', 'What-if scenario & Monte Carlo simulation updated.');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  const runOptimize = async () => {
    try {
      const res = await api.optimizeDecision(activeDatasetId, { total_budget: budget });
      setOptRes(res);
      pushToast('success', 'Linear programming resource allocation solved.');
    } catch (err: any) {
      pushToast('error', err.message);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg">Prescriptive Decision Studio & Scenario Simulator</h1>
        <p className="text-body-md text-light-on-surface-variant">
          What-if simulation, Monte Carlo uncertainty intervals, sensitivity tornado, and constrained LP optimization.
        </p>
      </div>

      {/* Interactive Scenario Controls */}
      <section className="diq-card flex flex-col gap-gutter-lg">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-gutter-md">
          <label className="flex flex-col gap-1 text-body-sm">
            <span className="font-label">Demand / Volume Shift: <strong className="font-mono">{demandPct}%</strong></span>
            <input type="range" min={-30} max={50} value={demandPct} onChange={(e) => setDemandPct(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1 text-body-sm">
            <span className="font-label">Price / Value Shift: <strong className="font-mono">{pricePct}%</strong></span>
            <input type="range" min={-25} max={25} value={pricePct} onChange={(e) => setPricePct(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1 text-body-sm">
            <span className="font-label">Operating Cost Shift: <strong className="font-mono">{costPct}%</strong></span>
            <input type="range" min={-20} max={35} value={costPct} onChange={(e) => setCostPct(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1 text-body-sm">
            <span className="font-label">Return / Risk Reduction: <strong className="font-mono">{isSupermarket ? 'N/A' : `${returnRedPct}%`}</strong></span>
            <input type="range" min={0} max={60} value={returnRedPct} disabled={isSupermarket} title={isSupermarket ? 'No return or cancellation indicator in this dataset' : undefined} onChange={(e) => setReturnRedPct(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1 text-body-sm">
            <span className="font-label">Budget Cap ($)</span>
            <input type="number" value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant font-mono" />
          </label>
        </div>
        <div className="flex flex-wrap gap-gutter-sm">
          <button type="button" onClick={runSimulation} className="diq-btn-primary">Simulate What-If & Monte Carlo</button>
          <button type="button" onClick={runOptimize} className="diq-btn-secondary">Solve LP Budget Allocation</button>
        </div>
      </section>

      {simRes?.status === 'completed' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
          <article className="lg:col-span-6 diq-card flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-md">{simRes.metric_name}</h2>
            <div className="grid grid-cols-3 gap-gutter-sm text-center">
              <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
                <div className="text-label-sm">Baseline</div>
                <div className="font-mono text-mono-md mt-1 tabular-nums">{simRes.baseline_outcome.toLocaleString()}</div>
              </div>
              <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-primary">
                <div className="text-label-sm text-light-primary">Proposed</div>
                <div className="font-mono text-mono-md mt-1 tabular-nums">{simRes.proposed_outcome.toLocaleString()}</div>
              </div>
              <div className="p-gutter-md rounded bg-success-container text-on-success-container">
                <div className="text-label-sm">P(Beat Baseline)</div>
                <div className="font-mono text-mono-md mt-1 tabular-nums">{simRes.uncertainty_monte_carlo.prob_beat_baseline_pct}%</div>
              </div>
            </div>
            <div className="text-body-sm font-mono">
              Monte Carlo (n={simRes.uncertainty_monte_carlo.trials}): P05={simRes.uncertainty_monte_carlo.p05.toLocaleString()} · P50={simRes.uncertainty_monte_carlo.p50.toLocaleString()} · P95={simRes.uncertainty_monte_carlo.p95.toLocaleString()}
            </div>
            <p className="text-body-sm text-warning">{simRes.disclaimer}</p>
          </article>

          <article className="lg:col-span-6 diq-card">
            <h2 className="font-title text-title-md mb-2">Sensitivity Swing (±10pp per Lever)</h2>
            <EChartBox
              option={{
                tooltip: { trigger: 'axis' },
                grid: { left: 160, right: 20, top: 10, bottom: 25 },
                xAxis: { type: 'value' },
                yAxis: { type: 'category', data: simRes.sensitivity_tornado.map((s: any) => s.lever).reverse() },
                series: [{ type: 'bar', data: simRes.sensitivity_tornado.map((s: any) => s.swing).reverse(), itemStyle: { color: '#0032C7' } }],
              }}
              height={240}
              title="Sensitivity Swing"
            />
          </article>
        </section>
      )}

      {optRes?.status === 'completed' && (
        <section className="diq-card flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md">LP Constrained Resource Allocation ({optRes.group_column})</h2>
            <StatusBadge status="completed" text={`Est. Lift +${optRes.estimated_lift_pct}%`} />
          </div>
          <EChartBox
            option={{
              tooltip: { trigger: 'axis' },
              legend: { data: ['Optimized Budget', 'Equal Baseline'] },
              xAxis: { type: 'category', data: optRes.allocations.map((a: any) => a.segment) },
              yAxis: { type: 'value' },
              series: [
                { name: 'Optimized Budget', type: 'bar', data: optRes.allocations.map((a: any) => a.recommended_budget), itemStyle: { color: '#0032C7' } },
                { name: 'Equal Baseline', type: 'bar', data: optRes.allocations.map((a: any) => a.baseline_equal_budget), itemStyle: { color: '#C4C5D9' } },
              ],
            }}
            height={270}
            title="LP Resource Allocation"
          />
        </section>
      )}
    </div>
  );
};

export const DecisionTrustPage: React.FC = () => {
  const { activeDatasetId, setPage } = useWorkspace();
  const trustQ = useQuery({
    queryKey: ['trust', activeDatasetId],
    queryFn: () => api.getTrust(activeDatasetId!),
    enabled: !!activeDatasetId,
  });
  if (!activeDatasetId) return <HonestStateCard title="Decision Reliability" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;
  const data = trustQ.data;
  if (!data) return <div className="diq-card">Evaluating Trust Gates & Perturbation Stability...</div>;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-headline text-headline-lg">Decision Reliability & Trust Gates</h1>
          <p className="text-body-md text-light-on-surface-variant">{data.guidance}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-mono-lg tabular-nums">{data.recommendation_stability_score}/100</span>
          <StatusBadge status={data.trust_status} />
        </div>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg">
        {(data.gates || []).map((g: any) => (
          <article key={g.gate} className="diq-card flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-title text-title-md capitalize">{g.gate.replace(/_/g, ' ')}</span>
              <StatusBadge status={g.status} />
            </div>
            <div className="font-mono text-mono-sm">Observed: {g.observed}</div>
            <div className="text-body-sm text-light-on-surface-variant">Threshold: {g.threshold}</div>
          </article>
        ))}
      </section>

      <section className="diq-card">
        <h2 className="font-title text-title-md mb-3">Perturbation Stress Tests</h2>
        <div className="divide-y divide-light-outline-variant/60">
          {(data.perturbation_tests || []).map((p: any, i: number) => (
            <div key={i} className="py-2 flex items-center justify-between text-body-sm">
              <span>{p.perturbation}</span>
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums">Metric shift: {p.metric_shift_pct}%</span>
                <StatusBadge status={p.stable ? 'passed' : 'warning'} text={p.stable ? 'Stable' : 'Sensitive'} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
