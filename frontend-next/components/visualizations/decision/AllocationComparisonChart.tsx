'use client';

import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AllocationData, ChartExportBundle, ChartTable } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { TooltipCard } from '@/components/visualizations/core/ChartTooltip';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatCurrency, formatNumeric, formatPercent } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from '@/components/visualizations/statistical/HorizontalBarChart';

export function AllocationComparisonChart({
  data,
  title,
  chartId,
  datasetId,
  description,
  measurement,
  interpretation,
  importance,
  threshold,
  sourceEndpoint,
  loading,
  error,
  onRetry,
  height = 290,
}: ChartShellProps & {
  data: AllocationData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const numericHeight = typeof height === 'number' ? height : 290;
  const chartData = useMemo(
    () =>
      data.allocations.map((row) => ({
        segment: row.segment,
        recommended: row.recommendedBudget,
        baseline: row.baselineEqualBudget,
        share: row.budgetSharePct,
        observedMean: row.observedMean,
        observations: row.observations,
      })),
    [data.allocations],
  );

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'segment', label: 'Segment' },
          { key: 'recommended_budget', label: 'Recommended budget', align: 'right' },
          { key: 'baseline_equal_budget', label: 'Equal baseline budget', align: 'right' },
          { key: 'budget_share_pct', label: 'Budget share %', align: 'right' },
          { key: 'observed_mean', label: `Observed mean (${data.valueColumn})`, align: 'right' },
          { key: 'observations', label: 'Observations', align: 'right' },
        ],
        data.allocations.map((row) => ({
          segment: row.segment,
          recommended_budget: row.recommendedBudget,
          baseline_equal_budget: row.baselineEqualBudget,
          budget_share_pct: row.budgetSharePct,
          observed_mean: row.observedMean,
          observations: row.observations,
        })),
      ),
    [data.allocations, data.valueColumn],
  );

  const exportBundle: ChartExportBundle = useMemo(
    () =>
      makeExportBundle({
        chartId,
        datasetId,
        title,
        sourceEndpoint,
        table,
        extra: {
          group_column: data.groupColumn,
          value_column: data.valueColumn,
          total_budget: data.totalBudget,
          estimated_lift_pct: data.estimatedLiftPct,
          method: data.method,
          disclaimer: data.disclaimer,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const hasData = chartData.length > 0;
  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={!hasData}
      emptyMessage="No allocation segments are available."
      table={table}
      exportBundle={exportBundle}
      measurement={measurement ?? `Budget assigned to each ${data.groupColumn} segment under the LP constraints.`}
      interpretation={
        interpretation ??
        `The optimized allocation is compared with an equal split of ${data.totalBudget !== null ? formatCurrency(data.totalBudget, 0) : 'the budget'}. ${data.estimatedLiftPct !== null ? `Estimated optimized lift: ${formatPercent(data.estimatedLiftPct, 2)} over the equal baseline.` : ''}`
      }
      importance={importance ?? 'Shows where the optimizer moves budget away from an equal split, subject to the minimum and maximum share constraints.'}
      threshold={threshold ?? 'Values reflect historical segment mean and volatility. Check constraint shares and the disclaimer before execution.'}
      minHeight={numericHeight}
    >
      <div className="flex flex-col gap-2">
        <ChartLegend
          items={[
            { label: 'Optimized budget', color: vizColor('primary'), style: 'solid' },
            { label: 'Equal baseline budget', color: vizColor('muted'), style: 'solid' },
          ]}
        />
        <div style={{ width: '100%', height: numericHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 16, left: 4, bottom: 28 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" vertical={false} />
              <XAxis
                dataKey="segment"
                tick={{ fontSize: 10, fill: 'var(--viz-axis)' }}
                interval={0}
                angle={chartData.length > 4 ? -20 : 0}
                textAnchor={chartData.length > 4 ? 'end' : 'middle'}
                height={chartData.length > 4 ? 50 : 30}
              />
              <YAxis tick={{ fontSize: 10, fill: 'var(--viz-axis)' }} width={62} tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 0, compact: true })} />
              <Tooltip
                cursor={{ fill: 'var(--viz-grid)', opacity: 0.35 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as (typeof chartData)[number] | undefined;
                  if (!row) return null;
                  return (
                    <TooltipCard
                      title={String(label)}
                      rows={[
                        { label: 'Optimized budget', value: row.recommended !== null ? formatCurrency(row.recommended, 0) : 'Not available', color: vizColor('primary') },
                        { label: 'Equal baseline', value: row.baseline !== null ? formatCurrency(row.baseline, 0) : 'Not available', color: vizColor('muted') },
                        { label: 'Budget share', value: row.share !== null ? formatPercent(row.share, 2) : 'Not available' },
                        { label: 'Observed mean', value: row.observedMean !== null ? formatNumeric(row.observedMean, { maximumFractionDigits: 3 }) : 'Not available' },
                        { label: 'Observations', value: row.observations !== null ? formatNumeric(row.observations, { maximumFractionDigits: 0 }) : 'Not available' },
                      ]}
                    />
                  );
                }}
              />
              <Bar dataKey="recommended" name="Optimized budget" fill={vizColor('primary')} radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={34} />
              <Bar dataKey="baseline" name="Equal baseline" fill={vizColor('muted')} radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={34} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        {data.disclaimer && <p className="text-body-sm text-warning">{data.disclaimer}</p>}
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Group column: {data.groupColumn} · value column: {data.valueColumn} · method: {data.method ? data.method.replace(/_/g, ' ') : 'not specified'}
        </p>
      </div>
    </ChartContainer>
  );
}
