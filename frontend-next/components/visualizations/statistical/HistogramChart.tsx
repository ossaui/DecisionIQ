'use client';

import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { BarChartData, ChartExportBundle, ChartTable, HistogramData } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { RechartsTooltip } from '@/components/visualizations/core/ChartTooltip';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatCount, formatNumeric, formatPercent } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import { HorizontalBarChart, type ChartShellProps } from './HorizontalBarChart';

export function HistogramChart({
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
  height = 270,
}: ChartShellProps & {
  data: HistogramData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const isCategorical = data.kind === 'categorical';
  const categoricalData: BarChartData = useMemo(
    () => ({
      bars: data.bins.map((bin) => ({
        key: `${bin.index}-${bin.label}`,
        label: bin.label,
        value: bin.count,
        colorRole: 'primary' as const,
        displayValue: `${formatCount(bin.count)} rows${bin.percentage !== null ? ` (${formatPercent(bin.percentage, 2)})` : ''}`,
        note: bin.percentage !== null ? `${formatPercent(bin.percentage, 2)} of non-null values` : undefined,
      })),
      valueLabel: 'Row count',
      unit: 'rows',
      referenceValue: null,
      referenceLabel: null,
      method: data.method,
      sampled: { sampled: data.sampled, method: data.method, sample_size: data.observations, population_size: data.totalRows, note: data.note },
    }),
    [data],
  );

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'label', label: isCategorical ? 'Category' : 'Bin' },
          { key: 'lower', label: 'Lower bound', align: 'right' },
          { key: 'upper', label: 'Upper bound', align: 'right' },
          { key: 'count', label: 'Count', align: 'right' },
          { key: 'percentage', label: 'Percentage (non-null)', align: 'right' },
        ],
        data.bins.map((bin) => ({
          label: bin.label,
          lower: bin.lower,
          upper: bin.upper,
          count: bin.count,
          percentage: bin.percentage,
        })),
      ),
    [data.bins, isCategorical],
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
          column: data.columnName,
          kind: data.kind,
          bin_edges: data.binEdges,
          observations: data.observations,
          total_rows: data.totalRows,
          missing_rows: data.missingRows,
          missing_pct: data.missingPct,
          method: data.method,
          sampled: data.sampled,
          truncated_categories: data.truncatedCategories,
          categories_total: data.categoriesTotal,
          other_count: data.otherCount,
          note: data.note ?? null,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  if (isCategorical) {
    return (
      <HorizontalBarChart
        data={categoricalData}
        title={title}
        chartId={chartId}
        datasetId={datasetId}
        description={description}
        measurement={measurement}
        interpretation={interpretation}
        importance={importance}
        threshold={threshold}
        sourceEndpoint={sourceEndpoint}
        loading={loading}
        error={error}
        onRetry={onRetry}
        height={height}
        emptyMessage="No categorical frequencies are available for this column."
      />
    );
  }

  const chartData = data.bins.map((bin) => ({
    label: bin.label,
    count: bin.count,
    percentage: bin.percentage,
    bin: bin.label,
  }));

  const empty = chartData.length === 0;
  const truncatedNote = data.truncatedCategories
    ? `Shows the top ${data.categoriesShown ?? data.bins.length} of ${data.categoriesTotal ?? 'many'} categories; ${data.otherCount} rows are in other categories.`
    : null;
  const sampling =
    data.sampled || data.note
      ? {
          sampled: data.sampled,
          method: data.method,
          sample_size: data.observations,
          population_size: data.totalRows,
          note: data.note ?? undefined,
        }
      : null;

  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={empty}
      emptyMessage="No chartable bins are available for this column."
      sampling={sampling}
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation}
      importance={importance}
      threshold={threshold}
      minHeight={typeof height === 'number' ? height : 240}
    >
      <div className="flex flex-col gap-2">
        <ChartLegend
          items={[
            { label: 'Row count per bin', color: vizColor('primary'), style: 'solid' },
            { label: 'Equal-width histogram computed in the backend', color: vizColor('muted'), style: 'dashed' },
          ]}
        />
        <div style={{ width: '100%', height }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 34 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--viz-axis)' }} angle={-24} textAnchor="end" height={54} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 10, fill: 'var(--viz-axis)' }} width={48} allowDecimals={false} tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 0, compact: true })} />
              <Tooltip
                cursor={{ fill: 'var(--viz-grid)', opacity: 0.35 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const item = payload[0]?.payload as (typeof chartData)[number] | undefined;
                  if (!item) return null;
                  return (
                    <RechartsTooltip
                      active={active}
                      payload={[{ name: 'Rows', value: item.count, color: vizColor('primary') }]}
                      label={String(label)}
                      title={`Bin ${item.label}`}
                      footer={item.percentage !== null ? `${formatPercent(item.percentage, 2)} of non-null observations` : undefined}
                    />
                  );
                }}
              />
              <Bar dataKey="count" name="Rows" fill={vizColor('primary')} radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={64} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {formatCount(data.observations)} finite observations · {formatCount(data.missingRows)} missing ({formatPercent(data.missingPct, 2)}) · {formatCount(data.totalRows)} total rows
          {truncatedNote ? ` · ${truncatedNote}` : ''}
        </p>
      </div>
    </ChartContainer>
  );
}
