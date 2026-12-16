'use client';
import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { adaptBoxPlot, adaptHistogram } from '@/lib/visualizations/adapters';
import { buildCsv } from '@/lib/visualizations/formatters';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

const HistogramChart = dynamic(() => import('@/components/visualizations/statistical/HistogramChart').then((mod) => mod.HistogramChart), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[270px] w-full" aria-hidden="true" />,
});
const BoxPlot = dynamic(() => import('@/components/visualizations/statistical/BoxPlot').then((mod) => mod.BoxPlot), {
  ssr: false,
  loading: () => <div className="diq-skeleton h-[170px] w-full" aria-hidden="true" />,
});

function errText(error: unknown): string {
  return error instanceof Error ? error.message : 'The server response could not be read.';
}

export const ExplorerPage: React.FC = () => {
  const { activeDatasetId, activeDataset, activeVersionId, globalSearch, setPage } = useWorkspace();
  const [tab, setTab] = useState<'visual' | 'grid'>('visual');
  const [selectedCol, setSelectedCol] = useState<string | null>(null);
  const [pageIdx, setPageIdx] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sortBy, setSortBy] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [filterCol, setFilterCol] = useState('');
  const [filterVal, setFilterVal] = useState('');
  const [searchInput, setSearchInput] = useState('');

  const profilingQ = useQuery({
    queryKey: ['profiling', activeDatasetId, activeVersionId],
    queryFn: () => api.getProfiling(activeDatasetId!, activeVersionId),
    enabled: !!activeDatasetId,
  });

  const columnsMeta = useMemo(() => profilingQ.data?.modules?.structural?.result?.columns || [], [profilingQ.data]);
  const statCols = profilingQ.data?.modules?.statistical?.result?.columns || [];
  const outlierCols = profilingQ.data?.modules?.outliers?.result?.columns || [];

  const filteredColumnList = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return q ? columnsMeta.filter((c: any) => c.column_name.toLowerCase().includes(q)) : columnsMeta;
  }, [columnsMeta, globalSearch]);

  useEffect(() => {
    if (filteredColumnList.length > 0 && (!selectedCol || !filteredColumnList.some((c: any) => c.column_name === selectedCol))) {
      setSelectedCol(filteredColumnList[0].column_name);
    }
  }, [filteredColumnList, selectedCol]);

  useEffect(() => {
    setPageIdx(1);
  }, [activeDatasetId, activeVersionId]);

  const inspectQ = useQuery({
    queryKey: ['inspect', activeDatasetId, selectedCol, activeVersionId],
    queryFn: () => api.inspectColumn(activeDatasetId!, selectedCol!, activeVersionId),
    enabled: !!activeDatasetId && !!selectedCol,
  });

  const gridQ = useQuery({
    queryKey: ['preview', activeDatasetId, activeVersionId, pageIdx, pageSize, sortBy, sortDir, searchInput, filterCol, filterVal],
    queryFn: () =>
      api.previewDataset(activeDatasetId!, {
        version_id: activeVersionId,
        page: pageIdx,
        page_size: pageSize,
        sort_by: sortBy,
        sort_dir: sortDir,
        search: searchInput,
        filter_col: filterCol,
        filter_val: filterVal,
      }),
    enabled: !!activeDatasetId && tab === 'grid',
  });

  const gridRows = gridQ.data?.rows || [];
  const gridCols = useMemo(() => gridQ.data?.columns || [], [gridQ.data]);
  const colHelper = useMemo(() => createColumnHelper<Record<string, any>>(), []);
  const tableColumns = useMemo(
    () =>
      gridCols.map((c: string) =>
        colHelper.accessor((row) => row[c], {
          id: c,
          header: () => (
            <button
              type="button"
              onClick={() => {
                if (sortBy === c) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                else {
                  setSortBy(c);
                  setSortDir('asc');
                }
              }}
              className="inline-flex items-center gap-1 font-label text-label-md hover:text-light-primary"
            >
              <span>{c}</span>
              {sortBy === c && <span className="text-[11px]">{sortDir === 'asc' ? '▲' : '▼'}</span>}
            </button>
          ),
          cell: (info) => {
            const val = info.getValue();
            if (val === null || val === undefined || val === '') {
              return <span className="px-1.5 py-0.5 rounded bg-warning-container/60 text-on-warning-container font-mono text-mono-sm">Null</span>;
            }
            return <span className="font-mono text-mono-sm tabular-nums">{String(val)}</span>;
          },
        }),
      ),
    [gridCols, sortBy, sortDir, colHelper],
  );

  const table = useReactTable({ data: gridRows, columns: tableColumns, getCoreRowModel: getCoreRowModel() });

  const insp: any = inspectQ.data;
  const statMatch = statCols.find((c: any) => c.column_name === selectedCol);
  const outMatch = outlierCols.find((c: any) => c.column_name === selectedCol);

  const prepared = useMemo(() => {
    if (!insp) return null;
    try {
      return {
        histogram: adaptHistogram(insp, selectedCol ?? undefined),
        box: adaptBoxPlot(insp, outMatch, selectedCol ?? undefined),
        error: null as string | null,
      };
    } catch (error) {
      return { histogram: null, box: null, error: errText(error) };
    }
  }, [insp, selectedCol, outMatch]);

  if (!activeDatasetId) {
    return <HonestStateCard title="Dataset Explorer" status="not_applicable" reason="Upload or select a dataset first." actionLabel="Go to Datasets" onAction={() => setPage('datasets')} />;
  }

  const exportVisibleCsv = () => {
    if (!gridRows.length) return;
    const blob = new Blob([buildCsv(gridRows, gridCols)], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${activeDataset?.name || 'dataset'}_filtered_page${pageIdx}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const datasetKey = `${activeDatasetId}:${activeVersionId ?? 'active'}:${selectedCol ?? 'none'}`;

  return (
    <div className="flex flex-col gap-gutter-xl">
      {/* Top Bar: Segmented View Switcher matching interactive_data_exploration_workbench */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">Interactive Exploration Workbench</h1>
          <p className="text-body-sm text-light-on-surface-variant">
            Click any feature to inspect distribution, quantiles, semantic role, and outliers, or switch to the server-paginated data grid.
          </p>
        </div>

        <div role="tablist" className="inline-flex items-center gap-1 p-1 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant w-fit">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'visual'}
            onClick={() => setTab('visual')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-label text-label-md transition-colors ${
              tab === 'visual' ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary shadow-sm' : 'text-light-on-surface-variant'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">bar_chart</span>
            <span>Visual Profile</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'grid'}
            onClick={() => setTab('grid')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-label text-label-md transition-colors ${
              tab === 'grid' ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary shadow-sm' : 'text-light-on-surface-variant'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">table_rows</span>
            <span>Data Grid (Paginated)</span>
          </button>
        </div>
      </section>

      {profilingQ.isError && (
        <div role="alert" className="diq-card text-body-sm text-light-error flex items-center justify-between gap-2">
          <span>Could not load column metadata: {errText(profilingQ.error)}</span>
          <button type="button" onClick={() => profilingQ.refetch()} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
        </div>
      )}

      {tab === 'visual' ? (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
          {/* Left Column Selector (3 cols) */}
          <aside className="lg:col-span-3 flex flex-col gap-gutter-sm max-h-[680px] overflow-y-auto pr-1">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-md">Columns ({filteredColumnList.length})</h2>
              <span className="text-label-sm font-label text-light-on-surface-variant">Click to inspect</span>
            </div>
            {filteredColumnList.map((col: any) => {
              const active = col.column_name === selectedCol;
              return (
                <button
                  key={col.column_name}
                  type="button"
                  onClick={() => setSelectedCol(col.column_name)}
                  className={`text-left rounded-md p-gutter-md transition-colors flex flex-col gap-1 ${
                    active
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container border-2 border-light-primary dark:border-dark-primary shadow-sm'
                      : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-mono-md truncate ${active ? 'text-light-primary dark:text-dark-primary' : ''}`}>{col.column_name}</span>
                    <span className="font-label text-label-sm text-light-secondary dark:text-dark-secondary shrink-0">{col.detected_type}</span>
                  </div>
                  <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                    {col.unique_count.toLocaleString()} distinct · {col.missing_percentage.toFixed(1)}% null
                  </span>
                </button>
              );
            })}
          </aside>

          {/* Main Visual Stage (6 cols) */}
          <div className="lg:col-span-6 flex flex-col gap-gutter-xl min-w-0">
            <article className="diq-card flex flex-col gap-gutter-md">
              <header className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-headline text-headline-md">{selectedCol || 'Select Column'} Distribution</h2>
                  <p className="text-body-sm text-light-on-surface-variant">
                    {insp?.semantic ? `Semantic role: ${insp.semantic.effective_semantic_type} (${Math.round(insp.semantic.confidence * 100)}% confidence)` : inspectQ.isError ? 'Inspection failed.' : 'Loading distribution...'}
                  </p>
                </div>
                {insp && <span className="diq-pill bg-light-surface-container text-light-primary font-mono tabular-nums">n = {insp.row_count.toLocaleString()}</span>}
              </header>

              {inspectQ.isError ? (
                <div role="alert" className="flex items-center justify-between gap-2 text-body-sm text-light-error">
                  <span>Could not inspect this column: {errText(inspectQ.error)}</span>
                  <button type="button" onClick={() => inspectQ.refetch()} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
                </div>
              ) : prepared?.error ? (
                <div role="alert" className="text-body-sm text-light-error">Distribution data could not be read: {prepared.error}</div>
              ) : prepared?.histogram ? (
                <HistogramChart
                  data={prepared.histogram}
                  title={`${selectedCol} distribution`}
                  chartId="explorer-histogram"
                  datasetId={datasetKey}
                  sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/inspect`}
                  description={
                    prepared.histogram.kind === 'categorical'
                      ? 'Frequency of the most common categories, as counted by the backend.'
                      : 'Equal-width histogram of numeric values, with bin edges computed by the backend.'
                  }
                  measurement={
                    prepared.histogram.kind === 'categorical'
                      ? 'Number of rows in each category. The top categories are shown; the rest are grouped as Other.'
                      : 'Number of finite numeric observations in each equal-width bin.'
                  }
                  interpretation="Bar height is the row count per bin or category. Hover a bar for exact counts and the share of non-null values. Use Data table for every bin edge and count."
                  importance="Shows the shape of the distribution: skew, gaps, spikes, and the range where most values sit."
                  threshold="Check missing rows, the compaction of extreme values, and any truncated categories before drawing conclusions."
                  height={270}
                />
              ) : (
                <div className="h-56 flex items-center justify-center text-body-sm text-light-on-surface-variant">
                  {inspectQ.isFetching ? 'Loading distribution...' : 'No chartable bins available.'}
                </div>
              )}
            </article>

            {prepared?.box && (
              <BoxPlot
                data={prepared.box}
                title="Quantiles, Dispersion & Outliers"
                chartId="explorer-boxplot"
                datasetId={datasetKey}
                sourceEndpoint={`/api/v1/datasets/${activeDatasetId}/inspect`}
                description="Quartiles, median, mean, and observed range for the selected numeric column."
                measurement="Position of the minimum, P25, median, P75, maximum, and mean on the column's numeric scale."
                interpretation="The box spans P25 to P75 (the interquartile range). The thick vertical line is the median. The diamond is the mean. Dashed whiskers reach the observed minimum and maximum."
                importance="Highlights dispersion and asymmetry, and shows whether the mean and median differ."
                threshold="Outlier counts come from the backend detectors listed under the plot. Whiskers show the full observed range, not a trimmed range."
                height={170}
              />
            )}

            {insp?.quantiles && Object.keys(insp.quantiles).length > 0 && (
              <div className="diq-card flex flex-col gap-gutter-md">
                <div className="flex items-center justify-between">
                  <h3 className="font-title text-title-md">Quantile & Dispersion Breakdown</h3>
                  <span className="font-mono text-mono-md text-light-secondary tabular-nums">
                    IQR: {((insp.quantiles.p75 ?? 0) - (insp.quantiles.p25 ?? 0)).toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-gutter-sm text-center">
                  {[
                    ['Min', insp.quantiles.min],
                    ['P25', insp.quantiles.p25],
                    ['Median', insp.quantiles.median],
                    ['P75', insp.quantiles.p75],
                    ['P99', insp.quantiles.p99],
                  ].map(([lbl, v]) => (
                    <div
                      key={String(lbl)}
                      className={`p-gutter-sm rounded ${
                        lbl === 'Median'
                          ? 'bg-light-surface-container border border-light-primary text-light-primary'
                          : 'bg-light-surface-container-low dark:bg-dark-surface-container'
                      }`}
                    >
                      <div className="font-label text-label-md">{lbl}</div>
                      <div className="font-mono text-mono-md tabular-nums mt-1">{v === null || v === undefined ? 'Not available' : Number(v).toLocaleString()}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Live Right Column Inspector (3 cols) */}
          <aside className="lg:col-span-3 diq-card flex flex-col gap-gutter-lg">
            <header className="flex items-center justify-between pb-gutter-sm border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2 className="font-title text-title-md">Column Inspector</h2>
              <StatusBadge status={insp?.missing_pct === 0 ? 'passed' : 'warning'} text={`${insp?.missing_pct ?? 0}% Null`} />
            </header>

            <dl className="flex flex-col gap-gutter-md text-body-sm">
              <div className="flex items-center justify-between">
                <dt className="text-light-on-surface-variant">Mean (μ)</dt>
                <dd className="font-mono tabular-nums">{insp?.quantiles?.mean ?? 'N/A'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-light-on-surface-variant">Std Dev (σ)</dt>
                <dd className="font-mono tabular-nums">{insp?.quantiles?.std ?? 'N/A'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-light-on-surface-variant">Skewness</dt>
                <dd className="font-mono tabular-nums">{statMatch?.distribution?.skewness?.toFixed(3) ?? 'N/A'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-light-on-surface-variant">Kurtosis</dt>
                <dd className="font-mono tabular-nums">{statMatch?.distribution?.excess_kurtosis?.toFixed(3) ?? 'N/A'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-light-on-surface-variant">Outliers (Consensus)</dt>
                <dd className="font-mono text-warning tabular-nums">
                  {outMatch?.agreement?.consensus_outlier_count != null ? `${outMatch.agreement.consensus_outlier_count} rows` : 'N/A'}
                </dd>
              </div>
            </dl>

            {insp?.sample_values && (
              <div className="pt-gutter-sm border-t border-light-outline-variant dark:border-dark-outline-variant">
                <div className="font-label text-label-sm text-light-on-surface-variant mb-1">Sample Values</div>
                <div className="font-mono text-mono-sm text-light-on-surface-variant break-words">
                  {insp.sample_values.join(', ')}
                </div>
              </div>
            )}

            <button type="button" onClick={() => setPage('anomalies')} className="diq-btn-secondary w-full text-label-md">
              Inspect Anomalies →
            </button>
          </aside>
        </section>
      ) : (
        /* Server-side Paginated TanStack Table Grid */
        <section className="diq-card flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <input
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPageIdx(1);
                }}
                placeholder="Global row search..."
                className="px-3 py-1.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant text-body-sm"
              />
              <select
                value={filterCol}
                onChange={(e) => setFilterCol(e.target.value)}
                className="px-2 py-1.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant text-body-sm"
              >
                <option value="">Filter column...</option>
                {gridCols.map((c: string) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input
                value={filterVal}
                onChange={(e) => {
                  setFilterVal(e.target.value);
                  setPageIdx(1);
                }}
                placeholder="Contains value..."
                className="px-3 py-1.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant text-body-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {gridQ.data ? `${gridQ.data.filtered_rows.toLocaleString()} matching rows` : gridQ.isError ? 'Load failed' : 'Loading...'}
              </span>
              <button type="button" onClick={exportVisibleCsv} disabled={!gridRows.length} className="diq-btn-secondary py-1.5 px-3 text-label-md disabled:opacity-50">
                Export Page CSV
              </button>
            </div>
          </div>

          {gridQ.isError && (
            <div role="alert" className="flex items-center justify-between gap-2 text-body-sm text-light-error">
              <span>Could not load rows: {errText(gridQ.error)}</span>
              <button type="button" onClick={() => gridQ.refetch()} className="diq-btn-secondary py-1 px-2.5 text-label-sm">Retry</button>
            </div>
          )}

          <div className="overflow-x-auto border border-light-outline-variant dark:border-dark-outline-variant rounded">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => (
                      <th key={header.id} className="px-3 py-2 whitespace-nowrap">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
                {gridQ.isLoading ? (
                  <tr>
                    <td colSpan={Math.max(1, gridCols.length)} className="px-3 py-6 text-body-sm text-light-on-surface-variant">Loading rows...</td>
                  </tr>
                ) : table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, gridCols.length)} className="px-3 py-6 text-body-sm text-light-on-surface-variant">No rows match the current filters.</td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr key={row.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container">
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-3 py-2 whitespace-nowrap">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-2 text-body-sm">
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPageIdx(1);
                }}
                className="px-2 py-1 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm"
              >
                {[25, 50, 100].map((sz) => (
                  <option key={sz} value={sz}>{sz}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pageIdx <= 1}
                onClick={() => setPageIdx((p) => Math.max(1, p - 1))}
                className="diq-btn-secondary py-1 px-3 text-label-md disabled:opacity-50"
              >
                Prev
              </button>
              <span className="font-mono text-mono-sm tabular-nums">
                Page {pageIdx} / {gridQ.data?.total_pages ?? 1}
              </span>
              <button
                type="button"
                disabled={pageIdx >= (gridQ.data?.total_pages ?? 1)}
                onClick={() => setPageIdx((p) => p + 1)}
                className="diq-btn-secondary py-1 px-3 text-label-md disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
