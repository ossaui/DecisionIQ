'use client';

import React, { useMemo } from 'react';
import { Brush, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ChartExportBundle, ChartTable, TemporalSeriesData } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { RechartsTooltip } from '@/components/visualizations/core/ChartTooltip';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatCount, formatDateOnly, formatNumeric, formatPValue, formatTimestamp } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from './HorizontalBarChart';

export function TemporalSeriesChart({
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
  height = 340,
}: ChartShellProps & {
  data: TemporalSeriesData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const numericHeight = typeof height === 'number' ? height : 340;
  const chartData = useMemo(
    () =>
      data.points.map((point) => ({
        timestamp: point.timestamp,
        observed: point.value,
        rollingMean: point.rollingMean,
      })),
    [data.points],
  );

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'timestamp', label: 'Timestamp' },
          { key: 'observed', label: `${data.metricLabel} (observed)`, align: 'right' },
          { key: 'rolling_mean', label: 'Rolling mean', align: 'right' },
        ],
        data.points.map((point) => ({
          timestamp: point.timestamp,
          observed: point.value,
          rolling_mean: point.rollingMean,
        })),
      ),
    [data.points, data.metricLabel],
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
          metric_label: data.metricLabel,
          date_column: data.dateColumn,
          value_column: data.valueColumn,
          aggregation: data.aggregation,
          frequency: data.frequency,
          total_periods: data.totalPeriods,
          displayed_periods: data.displayedPeriods,
          sampled: data.sampled,
          trend: data.trend,
          change_point: data.changePoint,
          rolling_window: data.rollingWindow,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const changePointTimestamp = data.changePoint?.timestamp
    ? chartData.find((point) => point.timestamp === data.changePoint?.timestamp || data.changePoint?.timestamp?.startsWith(point.timestamp) || point.timestamp.startsWith(data.changePoint?.timestamp?.slice(0, 10) ?? ''))?.timestamp ?? null
    : null;

  const trendText =
    data.trend.direction !== null
      ? `OLS trend: ${data.trend.direction.replace(/_/g, ' ')} (slope ${formatNumeric(data.trend.slopePerPeriod, { maximumFractionDigits: 4 })} per period, R² ${formatNumeric(data.trend.rSquared, { maximumFractionDigits: 4 })}, p = ${formatPValue(data.trend.pValue)}).`
      : 'Trend summary is not available.';
  const changePointText = data.changePoint
    ? `Change point: ${formatTimestamp(data.changePoint.timestamp)} (before mean ${formatNumeric(data.changePoint.beforeMean, { maximumFractionDigits: 4 })}, after mean ${formatNumeric(data.changePoint.afterMean, { maximumFractionDigits: 4 })}).`
    : '';

  const hasPoints = chartData.length > 0;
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
      emptyMessage="No temporal periods are available to plot."
      sampling={data.sampled}
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation ?? `${trendText} ${changePointText}`}
      importance={importance}
      threshold={threshold}
      minHeight={numericHeight}
    >
      <div className="flex flex-col gap-2">
        <ChartLegend
          items={[
            { label: 'Observed', color: vizColor('primary'), style: 'solid' },
            { label: 'Rolling mean (backend window)', color: vizColor('secondary'), style: 'solid' },
            ...(changePointTimestamp ? [{ label: 'Detected change point', color: vizColor('threshold'), style: 'dashed' as const }] : []),
          ]}
        />
        <div style={{ width: '100%', height: numericHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" vertical={false} />
              <XAxis dataKey="timestamp" tick={{ fontSize: 10, fill: 'var(--viz-axis)' }} tickFormatter={(value: string) => formatDateOnly(String(value))} minTickGap={36} />
              <YAxis tick={{ fontSize: 10, fill: 'var(--viz-axis)' }} width={58} tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 1, compact: true })} />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as (typeof chartData)[number] | undefined;
                  if (!row) return null;
                  return (
                    <RechartsTooltip
                      active={active}
                      payload={[
                        ...(row.observed !== null ? [{ name: 'Observed', value: row.observed, color: vizColor('primary') }] : []),
                        ...(row.rollingMean !== null ? [{ name: 'Rolling mean', value: row.rollingMean, color: vizColor('secondary') }] : []),
                      ]}
                      title={String(label)}
                    />
                  );
                }}
              />
              {changePointTimestamp && (
                <ReferenceLine x={changePointTimestamp} stroke={vizColor('threshold')} strokeDasharray="4 4" label={{ value: 'Change point', position: 'insideTopRight', fontSize: 10, fill: 'var(--viz-axis)' }} />
              )}
              <Line type="monotone" dataKey="observed" name="Observed" stroke={vizColor('primary')} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="rollingMean" name="Rolling mean" stroke={vizColor('secondary')} strokeWidth={2.25} dot={false} connectNulls={false} isAnimationActive={false} />
              {chartData.length > 20 && <Brush dataKey="timestamp" height={24} stroke={vizColor('primary')} fill="var(--viz-surface)" travellerWidth={8} tickFormatter={(value: string) => formatDateOnly(String(value))} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {formatCount(data.displayedPeriods)} plotted periods{data.totalPeriods !== null ? ` of ${formatCount(data.totalPeriods)} total` : ''} · frequency {data.frequency ?? 'not specified'} · {data.rollingWindow}
          {chartData.length > 20 ? ' Drag the brush handles to zoom.' : ''}
        </p>
      </div>
    </ChartContainer>
  );
}
