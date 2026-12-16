import type { ChartExportBundle, ChartTable, JsonScalar } from '@/types/visualization';
import { buildCsv, sanitizeFilename } from './formatters';

export function makeChartTable(columns: ChartTable['columns'], rows: Array<Record<string, JsonScalar>>): ChartTable {
  return { columns, rows };
}

export function makeExportBundle(input: {
  chartId: string;
  datasetId: string;
  title: string;
  sourceEndpoint?: string;
  table: ChartTable;
  extra?: Record<string, unknown>;
}): ChartExportBundle {
  const filenameBase = `${input.chartId}_${input.datasetId}`;
  return {
    filename: sanitizeFilename(filenameBase),
    csvRows: input.table.rows,
    json: {
      schema_version: 'decisioniq.visualization.v1',
      chart_id: input.chartId,
      dataset_id: input.datasetId,
      title: input.title,
      source_endpoint: input.sourceEndpoint ?? null,
      columns: input.table.columns,
      rows: input.table.rows,
      ...(input.extra ?? {}),
    },
  };
}

export function downloadChartExport(bundle: ChartExportBundle, kind: 'csv' | 'json'): void {
  if (typeof window === 'undefined') return;
  const isCsv = kind === 'csv';
  const content = isCsv
    ? buildCsv(bundle.csvRows, bundle.json.columns && Array.isArray(bundle.json.columns) ? (bundle.json.columns as Array<{ key: string }>).map((column) => column.key) : undefined)
    : `${JSON.stringify({ ...bundle.json, exported_at: new Date().toISOString() }, null, 2)}\n`;
  const blob = new Blob([content], { type: isCsv ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${bundle.filename}.${kind}`;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
