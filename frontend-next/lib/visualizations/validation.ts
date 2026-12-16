import type {
  AllocationData,
  AnalyticalRecord,
  AnalyticalTable,
  BarChartData,
  CorrelationMatrixData,
  ForecastData,
  HistogramData,
  RocData,
  ScatterData,
  SensitivityData,
  TemporalSeriesData,
} from '@/types/visualization';
import { ANALYTICAL_SCHEMA_VERSION } from '@/types/visualization';

export class VisualizationDataError extends Error {
  readonly code: string;

  constructor(message: string, code = 'invalid_visualization_data') {
    super(message);
    this.name = 'VisualizationDataError';
    this.code = code;
  }
}

export function assertCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new VisualizationDataError(message);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new VisualizationDataError(`${label} is malformed or missing.`);
  return value;
}

export function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new VisualizationDataError(`${label} is malformed or missing.`);
  return value;
}

export function finiteOrNull(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function integerOrNull(value: unknown): number | null {
  const parsed = finiteOrNull(value);
  return parsed === null ? null : Math.trunc(parsed);
}

export function stringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

function assertFiniteFields(values: Array<number | null>, label: string): void {
  for (const value of values) {
    if (value !== null && !Number.isFinite(value)) {
      throw new VisualizationDataError(`${label} contains a non-finite number.`);
    }
  }
}

export function validateHistogramData(data: HistogramData): HistogramData {
  assertCondition(data.bins.length > 0, 'Histogram has no bins to display.');
  for (const bin of data.bins) {
    assertCondition(Number.isFinite(bin.count) && bin.count >= 0, `Histogram bin "${bin.label}" has an invalid count.`);
    assertFiniteFields([bin.lower, bin.upper, bin.percentage], 'Histogram bounds');
  }
  return data;
}

export function validateBarChartData(data: BarChartData): BarChartData {
  for (const bar of data.bars) {
    assertFiniteFields([bar.value, bar.secondaryValue ?? null, bar.error ?? null], `Bar "${bar.label}"`);
    if (bar.error !== null && bar.error !== undefined) {
      assertCondition(bar.error >= 0, `Bar "${bar.label}" has a negative error value.`);
    }
  }
  return data;
}

export function validateCorrelationMatrix(data: CorrelationMatrixData): CorrelationMatrixData {
  const columns = new Set(data.columns);
  for (const cell of data.cells) {
    assertCondition(columns.has(cell.row) && columns.has(cell.column), 'Correlation cell refers to an unknown column.');
    if (cell.coefficient !== null) {
      assertCondition(Number.isFinite(cell.coefficient) && cell.coefficient >= -1.0000001 && cell.coefficient <= 1.0000001, 'Correlation coefficient is outside [-1, 1].');
    }
    assertFiniteFields([cell.pValue, cell.adjustedPValue], 'Correlation p-value');
  }
  return data;
}

export function validateTimeSeriesData(data: TemporalSeriesData): TemporalSeriesData {
  for (const point of data.points) {
    assertCondition(typeof point.timestamp === 'string' && point.timestamp.length > 0, 'Time-series point is missing a timestamp.');
    assertFiniteFields([point.value, point.rollingMean], 'Time-series value');
  }
  return data;
}

export function validateForecastData(data: ForecastData): ForecastData {
  for (const row of data.rows) {
    assertFiniteFields([row.history, row.forecast, row.lower80, row.upper80, row.lower95, row.upper95, row.band80, row.band95], 'Forecast value');
  }
  return data;
}

export function validateScatterData(data: ScatterData): ScatterData {
  for (const point of data.points) {
    assertCondition(Number.isFinite(point.x) && Number.isFinite(point.y), 'Scatter plot contains a non-finite coordinate.');
  }
  return data;
}

export function validateRocData(data: RocData): RocData {
  for (const point of [...data.points, ...data.baseline]) {
    assertCondition(Number.isFinite(point.fpr) && Number.isFinite(point.tpr), 'ROC curve contains a non-finite coordinate.');
  }
  return data;
}

export function validateSensitivityData(data: SensitivityData): SensitivityData {
  for (const lever of data.levers) {
    assertCondition(Number.isFinite(lever.low) && Number.isFinite(lever.high) && Number.isFinite(lever.swing), `Sensitivity lever "${lever.lever}" is invalid.`);
    assertCondition(lever.swing >= 0, `Sensitivity swing for "${lever.lever}" is negative.`);
  }
  return data;
}

export function validateAllocationData(data: AllocationData): AllocationData {
  for (const row of data.allocations) {
    assertFiniteFields([row.recommendedBudget, row.baselineEqualBudget, row.budgetSharePct, row.observedMean], `Allocation "${row.segment}"`);
  }
  return data;
}

function validateAnalyticalRecord(record: unknown, index: number): asserts record is AnalyticalRecord {
  const r = asRecord(record, `Analytical record ${index}`);
  assertCondition(typeof r.dataset_id === 'string' && r.dataset_id.length > 0, `Analytical record ${index} is missing dataset_id.`);
  assertCondition(typeof r.metric_id === 'string' && r.metric_id.length > 0, `Analytical record ${index} is missing metric_id.`);
  assertCondition(r.schema_version === ANALYTICAL_SCHEMA_VERSION, `Analytical record ${index} has an unsupported schema version.`);
  assertCondition(isRecord(r.source) && typeof r.source.endpoint === 'string', `Analytical record ${index} is missing source information.`);
  assertCondition(isRecord(r.dimension_values), `Analytical record ${index} has malformed dimensions.`);
  if (typeof r.metric_value === 'number') {
    assertCondition(Number.isFinite(r.metric_value), `Analytical record ${index} has a non-finite metric value.`);
  }
  for (const key of ['sample_size', 'baseline_value', 'observed_value', 'threshold', 'p_value', 'adjusted_p_value'] as const) {
    const value = r[key];
    if (value === null || value === undefined) continue;
    assertCondition(typeof value === 'number' && Number.isFinite(value), `Analytical record ${index} has a malformed or non-finite ${key}.`);
  }
}

export function validateAnalyticalTable(table: unknown): AnalyticalTable {
  const t = asRecord(table, 'Analytical table');
  assertCondition(t.schema_version === ANALYTICAL_SCHEMA_VERSION, 'Analytical table has an unsupported schema version.');
  assertCondition(typeof t.entity === 'string' && typeof t.dataset_id === 'string', 'Analytical table is missing entity or dataset id.');
  assertCondition(typeof t.available === 'boolean', 'Analytical table is missing availability state.');
  assertCondition(isRecord(t.source) && typeof t.source.endpoint === 'string', 'Analytical table is missing source information.');
  const records = asArray(t.records, 'Analytical records');
  records.forEach((record, index) => validateAnalyticalRecord(record, index));
  return table as AnalyticalTable;
}
