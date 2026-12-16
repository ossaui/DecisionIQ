'use client';

import React, { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ChartExportBundle, ChartTable, RocData } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { RechartsTooltip } from '@/components/visualizations/core/ChartTooltip';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatNumeric } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from './HorizontalBarChart';

export function RocCurveChart({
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
  height = 260,
}: ChartShellProps & {
  data: RocData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const numericHeight = typeof height === 'number' ? height : 260;
  const chartData = useMemo(
    () =>
      data.points.map((point) => ({
        fpr: point.fpr,
        model: point.tpr,
        random: point.fpr,
        tpr: point.tpr,
      })),
    [data.points],
  );

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'fpr', label: 'False positive rate', align: 'right' },
          { key: 'tpr', label: 'True positive rate (model)', align: 'right' },
          { key: 'random_tpr', label: 'Random baseline TPR', align: 'right' },
        ],
        chartData.map((row) => ({ fpr: row.fpr, tpr: row.tpr, random_tpr: row.random })),
      ),
    [chartData],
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
          roc_auc: data.auc,
          optimal_f1_threshold: data.optimalThreshold,
          optimal_f1_score: data.optimalF1,
          default_threshold: data.defaultThreshold,
          method: data.method,
          note: data.note,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const hasPoints = chartData.length > 0;
  const summary = [
    data.auc !== null ? `Held-out ROC AUC = ${formatNumeric(data.auc, { maximumFractionDigits: 4 })} (backend model card).` : 'ROC AUC is not available in the model card.',
    data.optimalThreshold !== null
      ? `Optimal F1 threshold = ${formatNumeric(data.optimalThreshold, { maximumFractionDigits: 4 })}, F1 = ${data.optimalF1 !== null ? formatNumeric(data.optimalF1, { maximumFractionDigits: 4 }) : 'Not available'}.`
      : '',
    'The diagonal is random guessing; curves closer to the top-left corner indicate better discrimination.',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={!hasPoints}
      emptyMessage="The held-out ROC curve has no points."
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation ?? summary}
      importance={importance}
      threshold={threshold}
      minHeight={numericHeight}
    >
      <div className="flex flex-col gap-2">
        <ChartLegend
          items={[
            { label: 'Model ROC curve', color: vizColor('primary'), style: 'solid' },
            { label: 'Random baseline (y = x)', color: vizColor('muted'), style: 'dashed' },
          ]}
        />
        <div style={{ width: '100%', height: numericHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" />
              <XAxis
                type="number"
                dataKey="fpr"
                domain={[0, 1]}
                tick={{ fontSize: 10, fill: 'var(--viz-axis)' }}
                tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 2 })}
              />
              <YAxis
                type="number"
                domain={[0, 1]}
                tick={{ fontSize: 10, fill: 'var(--viz-axis)' }}
                width={48}
                tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 2 })}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as (typeof chartData)[number] | undefined;
                  if (!row) return null;
                  return (
                    <RechartsTooltip
                      active={active}
                      payload={[
                        { name: 'Model TPR', value: row.model, color: vizColor('primary') },
                        { name: 'Random TPR', value: row.random, color: vizColor('muted') },
                      ]}
                      label={`FPR ${formatNumeric(Number(label), { maximumFractionDigits: 3 })}`}
                    />
                  );
                }}
              />
              <Line type="monotone" dataKey="random" name="Random baseline" stroke={vizColor('muted')} strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="model" name="Model" stroke={vizColor('primary')} strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          X: false positive rate · Y: true positive rate · {chartData.length} curve points (backend subsample) · {data.note}
        </p>
      </div>
    </ChartContainer>
  );
}
