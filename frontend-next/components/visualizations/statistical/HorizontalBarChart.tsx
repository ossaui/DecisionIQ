'use client';

import React, { useMemo, useState } from 'react';
import type { BarChartData, BarDatum, ChartExportBundle, ChartTable } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { TooltipCard } from '@/components/visualizations/core/ChartTooltip';
import { formatChartValue, formatNumeric } from '@/lib/visualizations/formatters';
import { vizColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';

export interface ChartShellProps {
  datasetId: string;
  description?: string;
  measurement?: string;
  interpretation?: string;
  importance?: string;
  threshold?: string;
  sourceEndpoint?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

type SortMode = 'provided' | 'desc' | 'asc' | 'label';

function sortBars(bars: BarDatum[], mode: SortMode): BarDatum[] {
  if (mode === 'provided') return bars;
  const copy = [...bars];
  if (mode === 'label') return copy.sort((a, b) => a.label.localeCompare(b.label));
  return copy.sort((a, b) => {
    if (a.value === null && b.value === null) return 0;
    if (a.value === null) return 1;
    if (b.value === null) return -1;
    return mode === 'desc' ? b.value - a.value : a.value - b.value;
  });
}

export function HorizontalBarChart({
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
  sortable = false,
  height,
  emptyMessage,
}: ChartShellProps & {
  data: BarChartData;
  title: string;
  chartId: string;
  sortable?: boolean;
  height?: number | string;
  emptyMessage?: string;
}) {
  const [sortMode, setSortMode] = useState<SortMode>('provided');
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const bars = useMemo(() => sortBars(data.bars, sortMode), [data.bars, sortMode]);

  const domain = useMemo(() => {
    const values: number[] = [0];
    for (const bar of bars) {
      if (bar.value !== null) {
        values.push(bar.value);
        if (bar.error !== null && bar.error !== undefined) {
          values.push(bar.value - bar.error, bar.value + bar.error);
        }
      }
      if (bar.secondaryValue !== null && bar.secondaryValue !== undefined) values.push(bar.secondaryValue);
    }
    if (data.referenceValue !== null && data.referenceValue !== undefined) values.push(data.referenceValue);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      if (max === 0) max = 1;
      else {
        min = Math.min(0, min);
        max = Math.max(0, max);
        if (min === max) max = min + 1;
      }
    }
    return { min, max, span: max - min };
  }, [bars, data.referenceValue]);

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'label', label: 'Label' },
          { key: 'value', label: data.valueLabel, align: 'right' },
          { key: 'unit', label: 'Unit' },
          { key: 'secondary_value', label: 'Comparison value', align: 'right' },
          { key: 'error', label: 'Uncertainty', align: 'right' },
          { key: 'note', label: 'Note' },
        ],
        bars.map((bar) => ({
          label: bar.label,
          value: bar.value,
          unit: data.unit ?? null,
          secondary_value: bar.secondaryValue ?? null,
          error: bar.error ?? null,
          note: bar.note ?? null,
        })),
      ),
    [bars, data.unit, data.valueLabel],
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
          value_label: data.valueLabel,
          unit: data.unit ?? null,
          reference_value: data.referenceValue ?? null,
          reference_label: data.referenceLabel ?? null,
          method: data.method ?? null,
          sampling: data.sampled ?? null,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const hasBars = bars.length > 0;
  const zeroPct = ((0 - domain.min) / domain.span) * 100;
  const refPct =
    data.referenceValue !== null && data.referenceValue !== undefined
      ? Math.max(0, Math.min(100, ((data.referenceValue - domain.min) / domain.span) * 100))
      : null;
  const activeBar = bars.find((bar) => bar.key === activeKey) ?? null;

  return (
    <ChartContainer
      title={title}
      description={description}
      chartId={chartId}
      datasetId={datasetId}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={!loading && !error && !hasBars}
      emptyMessage={emptyMessage || 'No values are available for this chart.'}
      sampling={data.sampled ?? null}
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation}
      importance={importance}
      threshold={threshold}
      minHeight={typeof height === 'number' ? height : 160}
      actions={
        sortable && hasBars ? (
          <label className="inline-flex items-center gap-1 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span>Sort</span>
            <select
              aria-label={`Sort ${title} bars`}
              value={sortMode}
              onChange={(event) => setSortMode(event.target.value as SortMode)}
              className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-label-sm"
            >
              <option value="provided">As provided</option>
              <option value="desc">Largest first</option>
              <option value="asc">Smallest first</option>
              <option value="label">Label A–Z</option>
            </select>
          </label>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-2">
        <div role="list" aria-label={title} className="flex flex-col gap-1.5">
          {bars.map((bar) => {
            const formatted = formatChartValue(bar.value, data.unit, bar.displayValue);
            const hasValue = bar.value !== null;
            let barLeft = 0;
            let barWidth = 0;
            if (bar.value !== null) {
              if (bar.value >= 0) {
                barLeft = zeroPct;
                barWidth = (bar.value / domain.span) * 100;
              } else {
                barLeft = ((bar.value - domain.min) / domain.span) * 100;
                barWidth = (-bar.value / domain.span) * 100;
              }
            }
            let errorStart = 0;
            let errorWidth = 0;
            if (bar.value !== null && bar.error !== null && bar.error !== undefined && bar.error > 0) {
              const lo = bar.value - bar.error;
              const hi = bar.value + bar.error;
              errorStart = ((lo - domain.min) / domain.span) * 100;
              errorWidth = ((hi - lo) / domain.span) * 100;
            }
            const rowId = `${chartId}-${bar.key}`;
            return (
              <div
                key={bar.key}
                role="listitem"
                tabIndex={0}
                aria-label={`${bar.label}: ${formatted}${bar.note ? `. ${bar.note}` : ''}`}
                onMouseEnter={() => setActiveKey(bar.key)}
                onMouseLeave={() => setActiveKey((current) => (current === bar.key ? null : current))}
                onFocus={() => setActiveKey(bar.key)}
                onBlur={() => setActiveKey((current) => (current === bar.key ? null : current))}
                className="relative grid grid-cols-1 sm:grid-cols-[minmax(110px,190px)_1fr_auto] items-center gap-x-2 gap-y-0.5 rounded px-1 py-0.5 hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container focus-visible:bg-light-surface-container-low"
              >
                <span className="text-body-sm text-light-on-surface dark:text-dark-on-surface break-words leading-tight" title={bar.label}>
                  {bar.label}
                </span>
                <div className="relative h-5 rounded-sm bg-light-surface-container low:bg-dark-surface-container" style={{ background: 'var(--viz-track)' }} aria-hidden="true">
                  <span className="absolute top-0 bottom-0 w-px" style={{ left: `${Math.max(0, Math.min(100, zeroPct))}%`, background: 'var(--viz-axis)', opacity: 0.35 }} />
                  {refPct !== null && (
                    <span className="absolute top-0 bottom-0 border-l border-dashed" style={{ left: `${refPct}%`, borderColor: 'var(--viz-threshold)', opacity: 0.9 }} />
                  )}
                  {hasValue && (
                    <span
                      className="absolute top-1 bottom-1 rounded-sm"
                      style={{
                        left: `${Math.max(0, Math.min(100, barLeft))}%`,
                        width: `${Math.max(0, Math.min(100, barWidth))}%`,
                        background: vizColor(bar.colorRole ?? 'primary'),
                        opacity: bar.value === 0 ? 0.25 : 1,
                      }}
                    />
                  )}
                  {hasValue && bar.value === 0 && (
                    <span className="absolute top-1 bottom-1 w-px" style={{ left: `${zeroPct}%`, background: 'var(--viz-axis)' }} />
                  )}
                  {errorWidth > 0 && (
                    <>
                      <span className="absolute top-1/2 h-0.5 -translate-y-1/2" style={{ left: `${errorStart}%`, width: `${errorWidth}%`, background: 'var(--viz-axis)' }} />
                      <span className="absolute top-1 bottom-1 w-px" style={{ left: `${errorStart}%`, background: 'var(--viz-axis)' }} />
                      <span className="absolute top-1 bottom-1 w-px" style={{ left: `${errorStart + errorWidth}%`, background: 'var(--viz-axis)' }} />
                    </>
                  )}
                </div>
                <span className="font-mono text-mono-sm tabular-nums text-light-on-surface dark:text-dark-on-surface text-left sm:text-right whitespace-nowrap">
                  {formatted}
                </span>
                {activeKey === bar.key && activeBar && (
                  <div id={`${rowId}-tooltip`} className="absolute z-30 top-full left-2 mt-1">
                    <TooltipCard
                      title={bar.label}
                      rows={[
                        { label: data.valueLabel, value: formatted },
                        ...(bar.secondaryValue !== null && bar.secondaryValue !== undefined
                          ? [{ label: bar.secondaryLabel || 'Comparison value', value: formatNumeric(bar.secondaryValue, { maximumFractionDigits: 4 }) }]
                          : []),
                        ...(bar.error !== null && bar.error !== undefined ? [{ label: 'Uncertainty (±)', value: formatNumeric(bar.error, { maximumFractionDigits: 4 }) }] : []),
                      ]}
                      footer={bar.note}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {refPct !== null && data.referenceLabel && (
          <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Dashed reference line: {data.referenceLabel} = {formatChartValue(data.referenceValue, data.unit)}
          </p>
        )}
      </div>
    </ChartContainer>
  );
}
