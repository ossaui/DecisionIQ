'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { EChartBox } from '@/components/charts/EChartBox';
import { HonestStateCard, StatusBadge } from '@/components/StatusBadge';
import { csvCell } from '@/lib/csv';
import { api } from '@/lib/api/client';
import { useWorkspace } from '@/providers/workspace';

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

  const columnsMeta = profilingQ.data?.modules?.structural?.result?.columns || [];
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
  const gridCols = gridQ.data?.columns || [];
  const colHelper = createColumnHelper<Record<string, any>>();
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

  if (!activeDatasetId) {
    return <HonestStateCard title="Dataset Explorer" status="not_applicable" reason="Upload or select a dataset first." actionLabel="Go to Datasets" onAction={() => setPage('datasets')} />;
  }

  const insp = inspectQ.data;
  const statMatch = statCols.find((c: any) => c.column_name === selectedCol);
  const outMatch = outlierCols.find((c: any) => c.column_name === selectedCol);

  const histOption = insp?.distribution
    ? {
        tooltip: { trigger: 'axis' },
        grid: { left: 48, right: 16, top: 20, bottom: 56 },
        xAxis: { type: 'category', data: insp.distribution.map((b: any) => b.bin), axisLabel: { rotate: 28, fontSize: 11 } },
        yAxis: { type: 'value' },
        series: [
          {
            type: 'bar',
            data: insp.distribution.map((b: any) => b.count),
            itemStyle: { color: '#0032C7', borderRadius: [4, 4, 0, 0] },
          },
        ],
      }
    : null;

  const exportVisibleCsv = () => {
    if (!gridRows.length) return;
    const headers = gridCols;
    const lines = [headers.map(csvCell).join(','), ...gridRows.map((r: any) => headers.map((h: string) => csvCell(r[h])).join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${activeDataset?.name || 'dataset'}_filtered_page${pageIdx}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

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
          <div className="lg:col-span-6 flex flex-col gap-gutter-xl">
            <article className="diq-card flex flex-col gap-gutter-md">
              <header className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-headline text-headline-md">{selectedCol || 'Select Column'} Distribution</h2>
                  <p className="text-body-sm text-light-on-surface-variant">
                    {insp?.semantic ? `Semantic role: ${insp.semantic.effective_semantic_type} (${Math.round(insp.semantic.confidence * 100)}% confidence)` : 'Loading distribution...'}
                  </p>
                </div>
                {insp && <span className="diq-pill bg-light-surface-container text-light-primary font-mono tabular-nums">n = {insp.row_count.toLocaleString()}</span>}
              </header>

              {histOption ? (
                <EChartBox option={histOption} height={270} title={`${selectedCol} distribution`} />
              ) : (
                <div className="h-56 flex items-center justify-center text-body-sm text-light-on-surface-variant">No chartable bins available.</div>
              )}
            </article>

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
                      <div className="font-mono text-mono-md tabular-nums mt-1">{Number(v).toLocaleString()}</div>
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
                {gridQ.data ? `${gridQ.data.filtered_rows.toLocaleString()} matching rows` : 'Loading...'}
              </span>
              <button type="button" onClick={exportVisibleCsv} className="diq-btn-secondary py-1.5 px-3 text-label-md">
                Export Page CSV
              </button>
            </div>
          </div>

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
                {table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-3 py-2 whitespace-nowrap">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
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
                className="diq-btn-secondary py-1 px-3 text-label-md"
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
                className="diq-btn-secondary py-1 px-3 text-label-md"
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
