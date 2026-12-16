'use client';

import React, { useMemo } from 'react';
import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import type { ChartExportBundle, ChartTable, ScatterData, ScatterPoint } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { TooltipCard } from '@/components/visualizations/core/ChartTooltip';
import { ChartLegend } from '@/components/visualizations/core/ChartLegend';
import { formatNumeric } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from './HorizontalBarChart';

function PointShape({ cx, cy, fill, shapeIndex }: { cx?: number; cy?: number; fill?: string; shapeIndex: number }) {
  if (cx === undefined || cy === undefined) return null;
  const r = 3.8;
  if (shapeIndex % 4 === 0) return <circle cx={cx} cy={cy} r={r} fill={fill} fillOpacity={0.8} stroke="var(--viz-surface)" strokeWidth={0.8} />;
  if (shapeIndex % 4 === 1) return <rect x={cx - r} y={cy - r} width={r * 2} height={r * 2} fill={fill} fillOpacity={0.8} stroke="var(--viz-surface)" strokeWidth={0.8} />;
  if (shapeIndex % 4 === 2) return <path d={`M ${cx} ${cy - r - 0.5} L ${cx + r} ${cy + r} L ${cx - r} ${cy + r} Z`} fill={fill} fillOpacity={0.8} stroke="var(--viz-surface)" strokeWidth={0.8} />;
  return <path d={`M ${cx} ${cy - r} L ${cx + r} ${cy} L ${cx} ${cy + r} L ${cx - r} ${cy} Z`} fill={fill} fillOpacity={0.8} stroke="var(--viz-surface)" strokeWidth={0.8} />;
}

export function ScatterPlot({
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
  data: ScatterData;
  title: string;
  chartId: string;
  height?: number | string;
}) {
  const numericHeight = typeof height === 'number' ? height : 260;
  const groups = useMemo(
    () => (data.groups.length > 0 ? data.groups : [{ id: 'all', label: 'Points', colorRole: 'primary' as const }]),
    [data.groups],
  );
  const groupedPoints = useMemo(
    () =>
      groups.map((group, index) => {
        const points =
          data.groups.length === 0
            ? data.points
            : data.points.filter((point) => point.clusterLabel === group.label || (data.groups.length === 1 && point.cluster === undefined));
        return { group, index, points };
      }),
    [data.points, data.groups, groups],
  );

  const domain = useMemo(() => {
    const xs = data.points.map((point) => point.x);
    const ys = data.points.map((point) => point.y);
    if (data.identityLine) {
      xs.push(0);
      ys.push(0);
    }
    const minX = xs.length ? Math.min(...xs) : 0;
    const maxX = xs.length ? Math.max(...xs) : 1;
    const minY = ys.length ? Math.min(...ys) : 0;
    const maxY = ys.length ? Math.max(...ys) : 1;
    const padX = minX === maxX ? Math.max(1, Math.abs(minX) * 0.1) : (maxX - minX) * 0.06;
    const padY = minY === maxY ? Math.max(1, Math.abs(minY) * 0.1) : (maxY - minY) * 0.06;
    return { x: [minX - padX, maxX + padX] as [number, number], y: [minY - padY, maxY + padY] as [number, number] };
  }, [data.points, data.identityLine]);

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'x', label: data.xLabel, align: 'right' },
          { key: 'y', label: data.yLabel, align: 'right' },
          { key: 'group', label: 'Group' },
        ],
        data.points.map((point) => ({
          x: point.x,
          y: point.y,
          group: point.clusterLabel ?? groups[0]?.label ?? 'Points',
        })),
      ),
    [data.points, data.xLabel, data.yLabel, groups],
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
          x_label: data.xLabel,
          y_label: data.yLabel,
          identity_line: data.identityLine,
          groups: data.groups,
          sampling: data.sampling,
          excluded_non_finite: data.excludedNonFinite,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const hasPoints = data.points.length > 0;
  const samplingNote = data.excludedNonFinite > 0 ? ` ${data.excludedNonFinite} non-finite point(s) were excluded from the plot.` : '';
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
      emptyMessage="No finite points are available for this scatter plot."
      sampling={{ ...data.sampling, note: `${data.sampling.note ?? ''}${samplingNote}`.trim() || undefined }}
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation ?? `X axis: ${data.xLabel}. Y axis: ${data.yLabel}.${data.identityLine ? ' The dashed diagonal marks perfect agreement (x = y).' : ''}`}
      importance={importance}
      threshold={threshold}
      minHeight={numericHeight}
    >
      <div className="flex flex-col gap-2">
        <ChartLegend
          items={[
            ...groups.map((group) => ({ label: group.label, color: vizColor(group.colorRole), style: 'dot' as const })),
            ...(data.identityLine ? [{ label: 'Perfect agreement (x = y)', color: vizColor('muted'), style: 'dashed' as const }] : []),
          ]}
        />
        <div style={{ width: '100%', height: numericHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--viz-grid)" />
              <XAxis
                type="number"
                dataKey="x"
                domain={domain.x}
                tick={{ fontSize: 10, fill: 'var(--viz-axis)' }}
                tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 1, compact: true })}
                name={data.xLabel}
              />
              <YAxis
                type="number"
                dataKey="y"
                domain={domain.y}
                tick={{ fontSize: 10, fill: 'var(--viz-axis)' }}
                width={56}
                tickFormatter={(value: number) => formatNumeric(value, { maximumFractionDigits: 1, compact: true })}
                name={data.yLabel}
              />
              <Tooltip
                cursor={{ strokeDasharray: '3 3', stroke: 'var(--viz-grid)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const point = payload[0]?.payload as ScatterPoint | undefined;
                  if (!point) return null;
                  return (
                    <TooltipCard
                      title={point.clusterLabel ?? groups[0]?.label ?? 'Point'}
                      rows={[
                        { label: data.xLabel, value: formatNumeric(point.x, { maximumFractionDigits: 4 }) },
                        { label: data.yLabel, value: formatNumeric(point.y, { maximumFractionDigits: 4 }) },
                      ]}
                    />
                  );
                }}
              />
              {data.identityLine && (
                <ReferenceLine
                  segment={[
                    { x: domain.x[0], y: domain.x[0] },
                    { x: domain.x[1], y: domain.x[1] },
                  ]}
                  stroke={vizColor('muted')}
                  strokeDasharray="5 4"
                  ifOverflow="hidden"
                />
              )}
              {groupedPoints.map(({ group, index, points }) => (
                <Scatter
                  key={group.id}
                  name={group.label}
                  data={points}
                  fill={vizColor(group.colorRole)}
                  isAnimationActive={false}
                  shape={(props: { cx?: number; cy?: number }) => (
                    <PointShape cx={props.cx} cy={props.cy} fill={vizColor(group.colorRole)} shapeIndex={index} />
                  )}
                />
              ))}
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          X: {data.xLabel} · Y: {data.yLabel} · {data.points.length} plotted point{data.points.length === 1 ? '' : 's'}
        </p>
      </div>
    </ChartContainer>
  );
}
