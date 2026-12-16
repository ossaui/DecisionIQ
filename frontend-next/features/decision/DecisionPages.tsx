'use client';
import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { HorizontalBarChart } from '@/components/visualizations/statistical/HorizontalBarChart';
import { adaptAllocation, adaptDecisionTrustPerturbations, adaptSensitivity } from '@/lib/visualizations/adapters';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

const SensitivityTornado = dynamic(() => import('@/components/visualizations/decision/SensitivityTornado').then((mod) => mod.SensitivityTornado), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[220px] w-full" aria-hidden="true" />,
});
const AllocationComparisonChart = dynamic(() => import('@/components/visualizations/decision/AllocationComparisonChart').then((mod) => mod.AllocationComparisonChart), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[280px] w-full" aria-hidden="true" />,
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

export const DecisionStudioPage: React.FC = () => {
  const { activeDatasetId, pushToast, setPage } = useWorkspace();
  const [demandPct, setDemandPct] = useState(10);
  const [pricePct, setPricePct] = useState(2);
  const [costPct, setCostPct] = useState(5);
  const [returnRedPct, setReturnRedPct] = useState(15);
  const [budget, setBudget] = useState(100000);
  const [simRes, setSimRes] = useState<any>(null);
  const [optRes, setOptRes] = useState<any>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [optError, setOptError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'sim' | 'opt' | null>(null);

  useEffect(() => {
    setSimRes(null);
    setOptRes(null);
    setSimError(null);
    setOptError(null);
  }, [activeDatasetId]);

  if (!activeDatasetId) return <HonestStateCard title="Decision Studio" status="not_applicable" reason="Select a dataset first." actionLabel="Datasets" onAction={() => setPage('datasets')} />;

  const runSimulation = async () => {
    setBusy('sim');
    setSimError(null);
    try {
      const res = await api.simulateDecision(activeDatasetId, {
        demand_change_pct: demandPct,
        price_change_pct: pricePct,
        cost_change_pct: costPct,
        return_reduction_pct: returnRedPct,
        budget_limit: budget,
      });
      setSimRes(res);
      pushToast('success', 'What-if scenario & Monte Carlo simulation updated.');
    } catch (err: any) {
      setSimError(err?.message || 'Decision simulation failed.');
      pushToast('error', err?.message || 'Decision simulation failed.');
    } finally {
      setBusy(null);
    }
  };

  const runOptimize = async () => {
    setBusy('opt');
    setOptError(null);
    try {
      const res = await api.optimizeDecision(activeDatasetId, { total_budget: budget });
      setOptRes(res);
      pushToast('success', 'Linear programming resource allocation solved.');
    } catch (err: any) {
      setOptError(err?.message || 'Budget optimization failed.');
      pushToast('error', err?.message || 'Budget optimization failed.');
    } finally {
      setBusy(null);
    }
  };

  const simChart = simRes?.status === 'completed' ? safeAdapt(() => adaptSensitivity(simRes)) : null;
  const optChart = optRes?.status === 'completed' ? safeAdapt(() => adaptAllocation(optRes)) : null;
  const mc = simRes?.uncertainty_monte_carlo;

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
            <span className="font-label">Return / Risk Reduction: <strong className="font-mono">{returnRedPct}%</strong></span>
            <input type="range" min={0} max={60} value={returnRedPct} onChange={(e) => setReturnRedPct(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1 text-body-sm">
            <span className="font-label">Budget Cap ($)</span>
            <input type="number" value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant font-mono" />
          </label>
        </div>
        <div className="flex flex-wrap gap-gutter-sm">
          <button type="button" onClick={runSimulation} disabled={busy !== null} className="diq-btn-primary disabled:opacity-60">
            {busy === 'sim' ? 'Simulating...' : 'Simulate What-If & Monte Carlo'}
          </button>
          <button type="button" onClick={runOptimize} disabled={busy !== null} className="diq-btn-secondary disabled:opacity-60">
            {busy === 'opt' ? 'Solving...' : 'Solve LP Budget Allocation'}
          </button>
        </div>
        {simError && (
          <div role="alert" className="text-body-sm text-light-error flex items-center justify-between gap-2">
            <span>Simulation error: {simError}</span>
            <button type="button" onClick={runSimulation} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
          </div>
        )}
        {optError && (
          <div role="alert" className="text-body-sm text-light-error flex items-center justify-between gap-2">
            <span>Optimization error: {optError}</span>
            <button type="button" onClick={runOptimize} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
          </div>
        )}
      </section>

      {simRes?.status === 'completed' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl">
          <article className="lg:col-span-5 diq-card flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-md">{simRes.metric_name}</h2>
            <div className="grid grid-cols-3 gap-gutter-sm text-center">
              <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container">
                <div className="text-label-sm">Baseline</div>
                <div className="font-mono text-mono-md mt-1 tabular-nums">{simRes.baseline_outcome != null ? simRes.baseline_outcome.toLocaleString() : 'Not available'}</div>
              </div>
              <div className="p-gutter-md rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-primary">
                <div className="text-label-sm text-light-primary">Proposed</div>
                <div className="font-mono text-mono-md mt-1 tabular-nums">{simRes.proposed_outcome != null ? simRes.proposed_outcome.toLocaleString() : 'Not available'}</div>
              </div>
              <div className="p-gutter-md rounded bg-success-container text-on-success-container">
                <div className="text-label-sm">P(Beat Baseline)</div>
                <div className="font-mono text-mono-md mt-1 tabular-nums">{mc?.prob_beat_baseline_pct != null ? `${mc.prob_beat_baseline_pct}%` : 'Not available'}</div>
              </div>
            </div>
            {mc && (
              <div className="text-body-sm font-mono">
                Monte Carlo (n={mc.trials}): P05={mc.p05 != null ? mc.p05.toLocaleString() : 'Not available'} · P50={mc.p50 != null ? mc.p50.toLocaleString() : 'Not available'} · P95={mc.p95 != null ? mc.p95.toLocaleString() : 'Not available'}
              </div>
            )}
            {simRes.disclaimer && <p className="text-body-sm text-warning">{simRes.disclaimer}</p>}
          </article>

          <div className="lg:col-span-7 min-w-0">
            {simChart?.error && (
              <div className="diq-card text-body-sm text-light-error" role="alert">Sensitivity data could not be read: {simChart.error}</div>
            )}
            {simChart?.data && (
              <SensitivityTornado
                data={simChart.data}
                title="Sensitivity Swing (±10pp per Lever)"
                chartId="decision-sensitivity"
                datasetId={`${activeDatasetId}:${demandPct}:${pricePct}:${costPct}:${returnRedPct}:${budget}`}
                sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/decision/simulate`}
                description="Each bar shows the outcome when one lever moves −10 and +10 percentage points around the proposed scenario."
                height={240}
              />
            )}
          </div>
        </section>
      )}

      {optRes?.status === 'completed' && (
        <section className="min-w-0">
          {optChart?.error && (
            <div className="diq-card text-body-sm text-light-error" role="alert">Allocation data could not be read: {optChart.error}</div>
          )}
          {optChart?.data && (
            <AllocationComparisonChart
              data={optChart.data}
              title={`LP Constrained Resource Allocation (${optRes.group_column})`}
              chartId="decision-allocation"
              datasetId={`${activeDatasetId}:${budget}`}
              sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/decision/optimize`}
              description="Optimized budget per segment compared with an equal-split baseline, both computed by the backend LP solver."
              height={280}
            />
          )}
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
  if (trustQ.isError) return <HonestStateCard title="Decision Reliability" status="error" reason={`Could not load the trust report: ${errText(trustQ.error)}`} actionLabel="Retry" onAction={() => trustQ.refetch()} />;
  const data: any = trustQ.data;
  if (!data) return <div className="diq-card">Evaluating Trust Gates & Perturbation Stability...</div>;
  const perturbationChart = safeAdapt(() => adaptDecisionTrustPerturbations(data));

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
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

      <section className="min-w-0">
        <HorizontalBarChart
          data={perturbationChart.data ?? { bars: [], valueLabel: 'Mean metric shift after perturbation', unit: 'percent' }}
          title="Perturbation Stress Tests"
          chartId="decision-perturbation-stability"
          datasetId={activeDatasetId}
          sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/trust`}
          description="Mean metric shift after each backend perturbation test, compared with the 5% stability threshold."
          measurement="Mean percentage shift of the decision metric after perturbing the data as described in each test."
          interpretation="Shorter bars mean the decision is more stable under that perturbation. Bars that cross the dashed 5% line are marked sensitive by the backend."
          importance="Stable recommendations are less likely to change when small data issues are corrected."
          threshold="Tests with shift at or above 5% are sensitive. Investigate those data conditions before relying on the recommendation."
          error={perturbationChart.error}
          emptyMessage="No perturbation tests are available in the trust report."
          height={210}
        />
      </section>
    </div>
  );
};
