'use client';

import React, { cloneElement, isValidElement, useCallback, useEffect, useId, useMemo, useState, type ReactElement } from 'react';
import type { ChartExportBundle, ChartTable, SamplingMetadata } from '@/types/visualization';
import { formatNumeric, samplingSummary } from '@/lib/visualizations/formatters';
import { downloadChartExport } from '@/lib/visualizations/export';
import { ChartEmptyState } from './ChartEmptyState';
import { ChartErrorState } from './ChartErrorState';
import { ChartLoadingState } from './ChartLoadingState';

const TABLE_PAGE_SIZE = 25;

export interface ChartContainerProps {
  title: string;
  description?: string;
  chartId?: string;
  datasetId?: string;
  children?: React.ReactNode;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty?: boolean;
  emptyMessage?: string;
  sampling?: SamplingMetadata | null;
  table?: ChartTable;
  exportBundle?: ChartExportBundle;
  measurement?: string;
  interpretation?: string;
  importance?: string;
  threshold?: string;
  actions?: React.ReactNode;
  className?: string;
  minHeight?: number;
}

export function ChartContainer({
  title,
  description,
  chartId,
  children,
  loading = false,
  error = null,
  onRetry,
  empty = false,
  emptyMessage,
  sampling = null,
  table,
  exportBundle,
  measurement,
  interpretation,
  importance,
  threshold,
  actions,
  className = '',
  minHeight = 180,
}: ChartContainerProps) {
  const titleId = useId();
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [fullscreen, setFullscreen] = useState(false);
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!table || page * TABLE_PAGE_SIZE < table.rows.length) return;
    setPage(0);
  }, [table, page]);

  const samplingNote = samplingSummary(sampling);
  const pageCount = table ? Math.max(1, Math.ceil(table.rows.length / TABLE_PAGE_SIZE)) : 1;
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = useMemo(
    () => (table ? table.rows.slice(currentPage * TABLE_PAGE_SIZE, (currentPage + 1) * TABLE_PAGE_SIZE) : []),
    [table, currentPage],
  );
  const hasTable = Boolean(table && table.rows.length > 0 && table.columns.length > 0);
  const hasBundle = Boolean(exportBundle);

  const handleExport = useCallback(
    (kind: 'csv' | 'json') => {
      if (exportBundle) downloadChartExport(exportBundle, kind);
    },
    [exportBundle],
  );

  const showError = Boolean(error);
  const showLoading = !showError && loading;
  const showEmpty = !showError && !showLoading && (empty || (view === 'table' ? !hasTable : false));
  const renderedChild = useMemo(() => {
    if (fullscreen && isValidElement(children)) {
      return cloneElement(children as ReactElement<Record<string, unknown>>, { height: 520 });
    }
    return children;
  }, [children, fullscreen]);

  const header = (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
            {title}
          </h3>
          {description && <p className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          {actions}
          {hasTable && (
            <button
              type="button"
              onClick={() => setView((current) => (current === 'table' ? 'chart' : 'table'))}
              aria-pressed={view === 'table'}
              className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-label-sm font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary dark:hover:border-dark-primary"
            >
              {view === 'table' ? 'View chart' : 'Data table'}
            </button>
          )}
          {hasBundle && (
            <>
              <button
                type="button"
                onClick={() => handleExport('csv')}
                aria-label={`Download ${title} data as CSV`}
                className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-label-sm font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary dark:hover:border-dark-primary"
              >
                CSV
              </button>
              <button
                type="button"
                onClick={() => handleExport('json')}
                aria-label={`Download ${title} data as JSON`}
                className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-label-sm font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary dark:hover:border-dark-primary"
              >
                JSON
              </button>
            </>
          )}
          {!fullscreen ? (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              aria-label={`Open ${title} in fullscreen`}
              title="Fullscreen"
              className="inline-flex items-center justify-center w-7 h-7 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary dark:hover:border-dark-primary"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                fullscreen
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              aria-label="Close fullscreen chart"
              className="diq-btn-secondary py-1 px-2 text-label-sm"
            >
              Close
            </button>
          )}
        </div>
      </div>
      {samplingNote && (
        <p className="rounded border border-warning/30 bg-warning-container/40 dark:bg-dark-surface-container px-2.5 py-1.5 text-label-sm text-light-on-surface dark:text-dark-on-surface" role="note">
          <span className="font-label">Sampled view: </span>
          {samplingNote}
        </p>
      )}
    </div>
  );

  const dataTable = (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto border border-light-outline-variant dark:border-dark-outline-variant rounded">
        <table className="w-full text-left border-collapse text-body-sm">
          <caption className="sr-only">{title} data table. Showing page {currentPage + 1} of {pageCount}.</caption>
          <thead className="bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant dark:border-dark-outline-variant">
            <tr>
              {table?.columns.map((column) => (
                <th key={column.key} scope="col" className={`px-2.5 py-1.5 font-label text-label-md whitespace-nowrap ${column.align === 'right' ? 'text-right' : 'text-left'}`}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
            {pageRows.map((row, rowIndex) => (
              <tr key={rowIndex} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container">
                {table?.columns.map((column) => {
                  const value = row[column.key];
                  return (
                    <td key={column.key} className={`px-2.5 py-1.5 font-mono text-mono-sm tabular-nums whitespace-nowrap ${column.align === 'right' ? 'text-right' : 'text-left'}`}>
                      {value === null || value === undefined ? (
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant italic">Not available</span>
                      ) : typeof value === 'number' ? (
                        formatNumeric(value, { maximumFractionDigits: 4 })
                      ) : typeof value === 'boolean' ? (
                        value ? 'Yes' : 'No'
                      ) : (
                        String(value)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table && table.rows.length > TABLE_PAGE_SIZE && (
        <div className="flex items-center justify-between gap-2 text-body-sm">
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Showing {currentPage * TABLE_PAGE_SIZE + 1}–{Math.min((currentPage + 1) * TABLE_PAGE_SIZE, table.rows.length)} of {table.rows.length} rows
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={currentPage <= 0} className="diq-btn-secondary py-1 px-2.5 text-label-sm">
              Prev
            </button>
            <span className="font-mono text-mono-sm tabular-nums">
              {currentPage + 1} / {pageCount}
            </span>
            <button type="button" onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))} disabled={currentPage >= pageCount - 1} className="diq-btn-secondary py-1 px-2.5 text-label-sm">
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const insights = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 pt-2">
      {measurement && (
        <p>
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">What is measured: </span>
          {measurement}
        </p>
      )}
      {interpretation && (
        <p>
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">How to read it: </span>
          {interpretation}
        </p>
      )}
      {importance && (
        <p>
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">Why it matters: </span>
          {importance}
        </p>
      )}
      {threshold && (
        <p className="text-warning">
          <span className="font-label text-label-md">Threshold / attention: </span>
          {threshold}
        </p>
      )}
    </div>
  );

  const figureBody = (
    <figure id={chartId ? `${chartId}-figure` : undefined} className={`flex flex-col gap-3 min-w-0 ${className}`} aria-labelledby={titleId} data-visualization={chartId || title}>
      {header}
      {showError ? (
        <ChartErrorState message={error || undefined} onRetry={onRetry} />
      ) : showLoading ? (
        <ChartLoadingState label={`Loading ${title}`} />
      ) : showEmpty ? (
        <ChartEmptyState message={emptyMessage} />
      ) : view === 'table' ? (
        dataTable
      ) : (
        <div className="min-w-0 w-full" style={{ minHeight }}>
          {renderedChild}
        </div>
      )}
      {insightsHasContent(measurement, interpretation, importance, threshold) && insights}
    </figure>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`${title} fullscreen view`}>
        <div className="diq-card w-full max-w-[min(1400px,96vw)] max-h-[94vh] overflow-auto flex flex-col gap-3">{figureBody}</div>
      </div>
    );
  }

  return <div className={`diq-card min-w-0 ${className}`}>{figureBody}</div>;
}

function insightsHasContent(measurement?: string, interpretation?: string, importance?: string, threshold?: string): boolean {
  return Boolean(measurement || interpretation || importance || threshold);
}
