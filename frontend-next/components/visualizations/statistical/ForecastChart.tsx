'use client';

import React, { useMemo } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ChartExportBundle, ChartTable, ForecastData } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { TooltipCard } from '@/components/visualizations/core/ChartTooltip';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatDateOnly, formatNumeric } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from './HorizontalBarChart';

export function ForecastChart({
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
  data: ForecastData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const numericHeight = typeof height === 'number' ? height : 340;
  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'timestamp', label: 'Timestamp' },
          { key: 'history', label: 'History', align: 'right' },
          { key: 'forecast', label: 'Forecast', align: 'right' },
          { key: 'lower80', label: 'Lower 80%', align: 'right' },
          { key: 'upper80', label: 'Upper 80%', align: 'right' },
          { key: 'lower95', label: 'Lower 95%', align: 'right' },
          { key: 'upper95', label: 'Upper 95%', align: 'right' },
        ],
        data.rows.map((row) => ({
          timestamp: row.timestamp,
          history: row.history,
          forecast: row.forecast,
          lower80: row.lower80,
          upper80: row.upper80,
          lower95: row.lower95,
          upper95: row.upper95,
        })),
      ),
    [data.rows],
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
          target_label: data.targetLabel,
          best_model: data.bestModel,
          frequency: data.frequency,
          horizon: data.horizon,
          models: data.models,
          limitations: data.limitations,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const rmse = data.backtestMetrics.rmse ?? null;
  const hasRows = data.rows.length > 0;
  const summary = `${data.bestModel ? `Best model: ${data.bestModel}. ` : ''}${rmse !== null ? `Backtest RMSE: ${formatNumeric(rmse, { maximumFractionDigits: 4 })}. ` : ''}Shaded bands are 80% and 95% forecast intervals from the backend.`;

  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={!hasRows}
      emptyMessage="The forecast response has no history or forecast points."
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
            { label: 'History', color: vizColor('primary'), style: 'solid' },
            { label: 'Forecast', color: vizColor('secondary'), style: 'solid' },
            { label: '80% prediction interval', color: vizColor('primary'), style: 'band' },
            { label: '95% prediction interval', color: vizColor('secondary'), style: 'band' },
          ]}
        />
        <div style={{ width: '100%', height: numericHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data.rows} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" vertical={false} />
              <XAxis dataKey="timestamp" tick={{ fontSize: 10, fill: 'var(--viz-axis)' }} tickFormatter={(value: string) => formatDateOnly(String(value))} minTickGap={36} />
              <YAxis tick={{ fontSize: 10, fill: 'var(--viz-axis)' }} width={60} tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 1, compact: true })} />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as (typeof data.rows)[number] | undefined;
                  if (!row) return null;
                  return (
                    <TooltipCard
                      title={String(label)}
                      rows={[
                        ...(row.history !== null ? [{ label: 'History', value: formatNumeric(row.history, { maximumFractionDigits: 3 }), color: vizColor('primary') }] : []),
                        ...(row.forecast !== null ? [{ label: 'Forecast', value: formatNumeric(row.forecast, { maximumFractionDigits: 3 }), color: vizColor('secondary') }] : []),
                        ...(row.lower80 !== null && row.upper80 !== null ? [{ label: '80% interval', value: `${formatNumeric(row.lower80, { maximumFractionDigits: 3 })} – ${formatNumeric(row.upper80, { maximumFractionDigits: 3 })}` }] : []),
                        ...(row.lower95 !== null && row.upper95 !== null ? [{ label: '95% interval', value: `${formatNumeric(row.lower95, { maximumFractionDigits: 3 })} – ${formatNumeric(row.upper95, { maximumFractionDigits: 3 })}` }] : []),
                      ]}
                    />
                  );
                }}
              />
              <Area type="monotone" dataKey="lower95" stackId="ci95" stroke="none" fill="transparent" isAnimationActive={false} />
              <Area type="monotone" dataKey="band95" stackId="ci95" stroke="none" fill={vizColor('secondary')} fillOpacity={0.14} isAnimationActive={false} />
              <Area type="monotone" dataKey="lower80" stackId="ci80" stroke="none" fill="transparent" isAnimationActive={false} />
              <Area type="monotone" dataKey="band80" stackId="ci80" stroke="none" fill={vizColor('primary')} fillOpacity={0.18} isAnimationActive={false} />
              <Line type="monotone" dataKey="history" name="History" stroke={vizColor('primary')} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="forecast" name="Forecast" stroke={vizColor('secondary')} strokeWidth={2.5} dot={false} connectNulls={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {data.limitations && <p className="text-body-sm text-warning">{data.limitations}</p>}
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Target: {data.targetLabel} · frequency {data.frequency ?? 'not specified'} · horizon {data.horizon ?? 'not specified'} periods
        </p>
      </div>
    </ChartContainer>
  );
}
