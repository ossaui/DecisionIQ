'use client';

import React, { useMemo } from 'react';
import type { BoxPlotData, ChartExportBundle, ChartTable } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatCount, formatNumeric, formatPercent } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from './HorizontalBarChart';

export function BoxPlot({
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
  height = 170,
}: ChartShellProps & {
  data: BoxPlotData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const numericHeight = typeof height === 'number' ? height : 170;
  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'statistic', label: 'Statistic' },
          { key: 'value', label: 'Value', align: 'right' },
          { key: 'unit', label: 'Unit' },
        ],
        [
          { statistic: 'Minimum', value: data.min, unit: null },
          { statistic: 'P25 (Q1)', value: data.p25, unit: null },
          { statistic: 'Median (P50)', value: data.median, unit: null },
          { statistic: 'P75 (Q3)', value: data.p75, unit: null },
          { statistic: 'Maximum', value: data.max, unit: null },
          { statistic: 'P95', value: data.p95, unit: null },
          { statistic: 'P99', value: data.p99, unit: null },
          { statistic: 'Mean', value: data.mean, unit: null },
          { statistic: 'Standard deviation', value: data.std, unit: null },
          { statistic: 'Sample size (rows)', value: data.sampleSize, unit: 'rows' },
          { statistic: 'Finite observations', value: data.finiteCount, unit: 'rows' },
          ...data.outlierCounts.map((item) => ({ statistic: `Outliers flagged by ${item.method}`, value: item.count, unit: 'rows' })),
        ],
      ),
    [data],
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
          quartiles: { min: data.min, p25: data.p25, median: data.median, p75: data.p75, max: data.max },
          whisker_definition: data.whiskerDefinition,
          outlier_counts: data.outlierCounts,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const hasEnough = data.p25 <= data.p75;
  if (!hasEnough) {
    return <ChartContainer title={title} description={description} chartId={chartId} datasetId={datasetId} empty table={table} exportBundle={exportBundle} measurement={measurement} interpretation={interpretation} importance={importance} threshold={threshold} emptyMessage="Quartiles are not available for this column." />;
  }

  const domainMin = data.min ?? data.p25;
  const domainMax = data.max ?? data.p75;
  const pad = domainMin === domainMax ? Math.max(1, Math.abs(domainMin) * 0.1) : 0;
  const lo = domainMin - pad;
  const hi = domainMax + pad;
  const span = hi - lo || 1;
  const width = 640;
  const left = 28;
  const right = 28;
  const plotWidth = width - left - right;
  const xOf = (value: number) => left + ((value - lo) / span) * plotWidth;
  const boxTop = 30;
  const boxHeight = 44;
  const centerY = boxTop + boxHeight / 2;
  const x25 = xOf(data.p25);
  const x75 = xOf(data.p75);
  const xMed = xOf(data.median);
  const xMin = data.min !== null ? xOf(data.min) : x25;
  const xMax = data.max !== null ? xOf(data.max) : x75;
  const xMean = data.mean !== null ? xOf(data.mean) : null;

  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation}
      importance={importance}
      threshold={threshold}
      minHeight={numericHeight}
    >
      <div className="flex flex-col gap-2">
        <ChartLegend
          items={[
            { label: 'Interquartile range (P25–P75)', color: vizColor('primary'), style: 'band' },
            { label: 'Median', color: vizColor('primary'), style: 'solid' },
            { label: 'Mean', color: vizColor('warning'), style: 'diamond' },
            { label: 'Whiskers: observed min to max', color: vizColor('muted'), style: 'dashed' },
          ]}
        />
        <div style={{ width: '100%', height: numericHeight }}>
          <svg viewBox={`0 0 ${width} 150`} role="img" aria-label={`Box plot for ${data.columnName}: minimum ${formatNumeric(data.min, { maximumFractionDigits: 4 })}, P25 ${formatNumeric(data.p25, { maximumFractionDigits: 4 })}, median ${formatNumeric(data.median, { maximumFractionDigits: 4 })}, P75 ${formatNumeric(data.p75, { maximumFractionDigits: 4 })}, maximum ${formatNumeric(data.max, { maximumFractionDigits: 4 })}`} className="w-full h-full overflow-visible">
            <title>{`Box plot: ${data.columnName}`}</title>
            <desc>{data.whiskerDefinition}</desc>
            {/* Whisker line and caps */}
            <line x1={xMin} x2={xMax} y1={centerY} y2={centerY} stroke={vizColor('muted')} strokeWidth={1.5} strokeDasharray="4 3" />
            <line x1={xMin} x2={xMin} y1={boxTop + 8} y2={boxTop + boxHeight - 8} stroke={vizColor('muted')} strokeWidth={1.5} />
            <line x1={xMax} x2={xMax} y1={boxTop + 8} y2={boxTop + boxHeight - 8} stroke={vizColor('muted')} strokeWidth={1.5} />
            {/* Box */}
            <rect x={x25} y={boxTop} width={Math.max(1, x75 - x25)} height={boxHeight} rx={4} fill={vizColor('primary')} fillOpacity={0.18} stroke={vizColor('primary')} strokeWidth={1.5} />
            {/* Median */}
            <line x1={xMed} x2={xMed} y1={boxTop} y2={boxTop + boxHeight} stroke={vizColor('primary')} strokeWidth={3} />
            {/* Mean marker */}
            {xMean !== null && (
              <g>
                <path d={`M ${xMean} ${centerY - 5} L ${xMean + 5} ${centerY} L ${xMean} ${centerY + 5} L ${xMean - 5} ${centerY} Z`} fill={vizColor('warning')} />
                <title>{`Mean: ${formatNumeric(data.mean, { maximumFractionDigits: 4 })}`}</title>
              </g>
            )}
            {/* Axis line */}
            <line x1={left} x2={width - right} y1={boxTop + boxHeight + 22} y2={boxTop + boxHeight + 22} stroke="var(--viz-axis)" strokeOpacity={0.35} />
            {data.min !== null && (
              <text x={xMin} y={boxTop + boxHeight + 38} textAnchor="middle" fontSize="10" fill="var(--viz-axis)">
                Min {formatNumeric(data.min, { maximumFractionDigits: 2 })}
              </text>
            )}
            {data.max !== null && (
              <text x={xMax} y={boxTop + boxHeight + 38} textAnchor="middle" fontSize="10" fill="var(--viz-axis)">
                Max {formatNumeric(data.max, { maximumFractionDigits: 2 })}
              </text>
            )}
            <text x={x25} y={boxTop - 8} textAnchor="middle" fontSize="10" fill="var(--viz-axis)">
              P25 {formatNumeric(data.p25, { maximumFractionDigits: 2 })}
            </text>
            <text x={xMed} y={boxTop - 8} textAnchor="middle" fontSize="10" fontWeight={600} fill="var(--viz-axis)">
              Median {formatNumeric(data.median, { maximumFractionDigits: 2 })}
            </text>
            <text x={x75} y={boxTop - 8} textAnchor="middle" fontSize="10" fill="var(--viz-axis)">
              P75 {formatNumeric(data.p75, { maximumFractionDigits: 2 })}
            </text>
          </svg>
        </div>
        <div className="flex flex-wrap gap-2 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {data.outlierCounts.length === 0 ? (
            <span>No outlier detector summary is available for this column.</span>
          ) : (
            data.outlierCounts.map((item) => (
              <span key={item.method} className="inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-2 py-0.5">
                <span className="font-label">{item.method}:</span>
                <span className="font-mono tabular-nums">{formatCount(item.count)} flagged</span>
                {item.percentage !== null && <span>({formatPercent(item.percentage, 2)})</span>}
              </span>
            ))
          )}
        </div>
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{data.whiskerDefinition}</p>
      </div>
    </ChartContainer>
  );
}
