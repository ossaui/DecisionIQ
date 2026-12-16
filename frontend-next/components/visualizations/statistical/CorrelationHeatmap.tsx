'use client';

import React, { useMemo, useState } from 'react';
import type { ChartExportBundle, ChartTable, CorrelationCell, CorrelationMatrixData } from '@/types/visualization';
import { ChartContainer } from '@/components/visualizations/core/ChartContainer';
import { formatCoefficient, formatCount, formatPValue } from '@/lib/visualizations/formatters';
import { divergingColor, divergingTextColor } from '@/lib/visualizations/theme';
import { makeChartTable, makeExportBundle } from '@/lib/visualizations/export';
import type { ChartShellProps } from './HorizontalBarChart';

export function CorrelationHeatmap({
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
  onSelectCell,
  height,
}: ChartShellProps & {
  data: CorrelationMatrixData;
  title: string;
  chartId: string;
  height?: number | string;
  onSelectCell?: (cell: CorrelationCell) => void;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeCell = useMemo(
    () => data.cells.find((cell) => `${cell.row}|${cell.column}` === activeKey) ?? null,
    [activeKey, data.cells],
  );
  const alpha = data.significanceLevel ?? 0.05;

  const table: ChartTable = useMemo(
    () =>
      makeChartTable(
        [
          { key: 'row', label: 'Column A' },
          { key: 'column', label: 'Column B' },
          { key: 'coefficient', label: 'Pearson r', align: 'right' },
          { key: 'p_value', label: 'p-value', align: 'right' },
          { key: 'adjusted_p_value', label: 'FDR-adjusted p-value', align: 'right' },
          { key: 'significant', label: 'Significant' },
          { key: 'observations', label: 'Observations', align: 'right' },
          { key: 'strength', label: 'Strength' },
          { key: 'reason', label: 'Note' },
        ],
        data.cells.map((cell) => ({
          row: cell.row,
          column: cell.column,
          coefficient: cell.coefficient,
          p_value: cell.pValue,
          adjusted_p_value: cell.adjustedPValue,
          significant: cell.statisticallySignificant,
          observations: cell.observations,
          strength: cell.strength,
          reason: cell.reason ?? null,
        })),
      ),
    [data.cells],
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
          columns: data.columns,
          significance_level: data.significanceLevel,
          multiple_testing_method: data.multipleTestingMethod,
          method: data.methodLabel,
          truncated: data.truncated,
          warning: data.warning,
        },
      }),
    [chartId, datasetId, title, sourceEndpoint, table, data],
  );

  const empty = data.columns.length < 2 || data.cells.length === 0;
  const columns = data.columns;
  const template = `minmax(120px, 180px) repeat(${columns.length}, minmax(54px, 1fr))`;
  const detailId = `${chartId}-cell-detail`;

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
      emptyMessage="At least two numeric columns are needed for a correlation matrix."
      table={table}
      exportBundle={exportBundle}
      measurement={measurement}
      interpretation={interpretation}
      importance={importance}
      threshold={threshold}
      minHeight={typeof height === 'number' ? height : 260}
    >
      <div className="flex flex-col gap-2">
        <div className="overflow-x-auto pb-1" role="region" aria-label="Correlation matrix, scroll horizontally for all columns" tabIndex={0}>
          <div className="inline-grid gap-1 min-w-[320px]" style={{ gridTemplateColumns: template }} role="grid" aria-label="Pearson correlation matrix">
            <div role="columnheader" aria-label="Row labels" className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant self-end pb-1">
              Column
            </div>
            {columns.map((column) => (
              <div
                key={`header-${column}`}
                role="columnheader"
                className="text-label-sm font-label text-center text-light-on-surface-variant dark:text-dark-on-surface-variant pb-1 px-1 truncate"
                title={column}
              >
                {column}
              </div>
            ))}
            {columns.map((row) => (
              <React.Fragment key={`row-${row}`}>
                <div role="rowheader" className="text-label-sm font-mono text-light-on-surface dark:text-dark-on-surface pr-2 truncate self-center" title={row}>
                  {row}
                </div>
                {columns.map((column) => {
                  const cell = data.cells.find((item) => item.row === row && item.column === column);
                  const key = `${row}|${column}`;
                  const missing = !cell || cell.coefficient === null;
                  const isIdentity = row === column;
                  const marker = cell?.statisticallySignificant === true && !isIdentity ? '*' : '';
                  const label = !cell
                    ? `${row} with ${column}: not available`
                    : missing
                      ? `${row} with ${column}: not available`
                      : `${row} with ${column}: r = ${formatCoefficient(cell.coefficient)}, ${cell.statisticallySignificant === true ? 'statistically significant' : cell.statisticallySignificant === false ? 'not statistically significant' : 'significance not tested'}${cell.adjustedPValue !== null ? `, adjusted p = ${formatPValue(cell.adjustedPValue)}` : ''}, n = ${cell.observations !== null ? formatCount(cell.observations) : 'not available'}${isIdentity ? '. Identity diagonal.' : ''}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="gridcell"
                      aria-label={label}
                      aria-describedby={activeKey === key ? detailId : undefined}
                      onMouseEnter={() => setActiveKey(key)}
                      onMouseLeave={() => setActiveKey((current) => (current === key ? null : current))}
                      onFocus={() => setActiveKey(key)}
                      onBlur={() => setActiveKey((current) => (current === key ? null : current))}
                      onClick={() => {
                        if (cell && onSelectCell) onSelectCell(cell);
                        setActiveKey(key);
                      }}
                      className="relative h-9 rounded-sm border border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-mono-sm font-mono tabular-nums transition-shadow hover:z-10 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-light-primary"
                      style={{
                        background: missing
                          ? 'repeating-linear-gradient(135deg, var(--viz-track), var(--viz-track) 4px, var(--viz-surface) 4px, var(--viz-surface) 8px)'
                          : divergingColor(cell.coefficient),
                        color: missing ? 'var(--viz-axis)' : divergingTextColor(cell.coefficient),
                      }}
                      title={label}
                    >
                      <span className="inline-flex items-center justify-center gap-0.5 w-full">
                        {missing ? '—' : formatCoefficient(cell.coefficient, 2)}
                        {marker && <span aria-hidden="true" className="text-[12px] leading-none">{marker}</span>}
                      </span>
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-24 h-2 rounded-full" style={{ background: 'linear-gradient(to right, rgb(0,106,97), rgb(244,246,251), rgb(0,50,199))' }} aria-hidden="true" />
            <span>−1 negative (teal) · 0 neutral · +1 positive (blue)</span>
          </span>
          <span><span aria-hidden="true">*</span> FDR-adjusted p &lt; {alpha}</span>
          <span>— Not available (never zero)</span>
        </div>
        {data.warning && <p className="text-body-sm text-warning">{data.warning}</p>}
        {data.truncated && (
          <p className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Showing {data.columns.length} of {data.allNumericColumns.length} numeric columns. Filter to a smaller set for a less busy matrix.
          </p>
        )}
        <div id={detailId} aria-live="polite" className="min-h-[44px] rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2 text-body-sm">
          {activeCell ? (
            <div className="flex flex-col gap-0.5">
              <span className="font-mono text-mono-md">
                {activeCell.row} × {activeCell.column} · r = {formatCoefficient(activeCell.coefficient)}
                {activeCell.statisticallySignificant === true && activeCell.row !== activeCell.column ? ' *' : ''}
              </span>
              <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {activeCell.reason
                  ? activeCell.reason
                  : `Adjusted p = ${formatPValue(activeCell.adjustedPValue)} · raw p = ${formatPValue(activeCell.pValue)} · n = ${activeCell.observations !== null ? formatCount(activeCell.observations) : 'Not available'} · strength: ${activeCell.strength ?? 'Not available'}`}
              </span>
              {onSelectCell && activeCell.coefficient !== null && (
                <span className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Select the cell to open full evidence details.</span>
              )}
            </div>
          ) : (
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Hover, focus, or select a cell to inspect the coefficient, FDR-adjusted p-value, and sample size. {data.methodLabel}.
            </span>
          )}
        </div>
      </div>
    </ChartContainer>
  );
}
