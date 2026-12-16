/**
 * Visualization-facing types.
 *
 * Canonical analytical types mirror the FastAPI contract in
 * src/decisioniq/analytics/schemas.py. Chart-specific types are produced only
 * by adapters in lib/visualizations/adapters.ts, so components never read
 * backend response shapes directly.
 */

export type JsonScalar = string | number | boolean | null;

export const ANALYTICAL_SCHEMA_VERSION = 'decisioniq.analytical.v1';

export interface SamplingMetadata {
  sampled: boolean;
  method?: string | null;
  sample_size?: number | null;
  population_size?: number | null;
  seed?: number | null;
  note?: string | null;
}

export interface SourceInfo {
  system: string;
  endpoint: string;
  artifact_kind?: string | null;
  artifact_id?: string | null;
  engine?: string | null;
}

export interface AnalyticalRecord {
  schema_version: string;
  dataset_id: string;
  analysis_id: string;
  experiment_id?: string | null;
  metric_id: string;
  metric_value: JsonScalar;
  metric_unit?: string | null;
  dimension_values: Record<string, JsonScalar>;
  timestamp?: string | null;
  statistical_method?: string | null;
  sample_size?: number | null;
  baseline_value?: number | null;
  observed_value?: number | null;
  threshold?: number | null;
  p_value?: number | null;
  adjusted_p_value?: number | null;
  statistically_significant?: boolean | null;
  status?: string | null;
  data_freshness?: string | null;
  aggregation_method?: string | null;
  sampling: SamplingMetadata;
  source: SourceInfo;
  notes?: string | null;
}

export interface AnalyticalColumn {
  name: string;
  dtype: 'string' | 'integer' | 'number' | 'boolean' | 'datetime' | 'json';
  role: 'metric' | 'dimension' | 'metadata';
  unit?: string | null;
  description?: string | null;
  nullable: boolean;
}

export interface AnalyticalTable {
  schema_version: string;
  entity: string;
  title: string;
  description: string;
  dataset_id: string;
  dataset_name?: string | null;
  version_id?: string | null;
  analysis_id: string;
  generated_at: string;
  data_freshness?: string | null;
  available: boolean;
  reason?: string | null;
  columns: AnalyticalColumn[];
  records: AnalyticalRecord[];
  sampling: SamplingMetadata;
  source: SourceInfo;
  metadata: Record<string, unknown>;
}

export type ColorRole = 'primary' | 'secondary' | 'warning' | 'error' | 'tertiary' | 'muted' | 'threshold';

export interface BarDatum {
  key: string;
  label: string;
  value: number | null;
  secondaryValue?: number | null;
  error?: number | null;
  colorRole?: ColorRole;
  displayValue?: string;
  secondaryLabel?: string;
  note?: string;
}

export interface BarChartData {
  bars: BarDatum[];
  valueLabel: string;
  unit?: string | null;
  referenceValue?: number | null;
  referenceLabel?: string | null;
  method?: string | null;
  sampled?: SamplingMetadata;
}

export interface HistogramBin {
  index: number;
  label: string;
  lower: number | null;
  upper: number | null;
  count: number;
  percentage: number | null;
}

export interface HistogramData {
  columnName: string;
  kind: 'histogram' | 'categorical';
  bins: HistogramBin[];
  binEdges: number[];
  observations: number;
  totalRows: number;
  missingRows: number;
  missingPct: number;
  sampled: boolean;
  method: string;
  truncatedCategories: boolean;
  categoriesTotal: number | null;
  categoriesShown: number | null;
  otherCount: number;
  note?: string | null;
}

export interface BoxPlotData {
  columnName: string;
  min: number | null;
  p25: number;
  median: number;
  p75: number;
  max: number | null;
  p95: number | null;
  p99: number | null;
  mean: number | null;
  std: number | null;
  sampleSize: number | null;
  finiteCount: number | null;
  outlierCounts: Array<{
    method: string;
    count: number;
    percentage: number | null;
    threshold: number | null;
  }>;
  whiskerDefinition: string;
}

export interface CorrelationCell {
  row: string;
  column: string;
  coefficient: number | null;
  pValue: number | null;
  adjustedPValue: number | null;
  statisticallySignificant: boolean | null;
  observations: number | null;
  strength: string | null;
  method: string;
  reason?: string;
}

export interface CorrelationMatrixData {
  columns: string[];
  allNumericColumns: string[];
  cells: CorrelationCell[];
  methodLabel: string;
  significanceLevel: number | null;
  multipleTestingMethod: string | null;
  truncated: boolean;
  warning: string | null;
}

export interface NetworkNode {
  id: string;
  group: 'numeric' | 'categorical';
}

export interface NetworkEdge {
  source: string;
  target: string;
  weight: number;
  signedValue: number;
  pValue: number | null;
  edgeType: string;
}

export interface RelationshipNetworkData {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  totalEdgesBeforeLimit: number;
}

export interface TimeSeriesPoint {
  timestamp: string;
  value: number | null;
  rollingMean: number | null;
}

export interface TemporalSeriesData {
  points: TimeSeriesPoint[];
  metricLabel: string;
  dateColumn: string;
  valueColumn: string | null;
  aggregation: string | null;
  frequency: string | null;
  totalPeriods: number | null;
  displayedPeriods: number;
  sampled: SamplingMetadata;
  backendTruncated: boolean;
  trend: {
    direction: string | null;
    slopePerPeriod: number | null;
    rSquared: number | null;
    pValue: number | null;
  };
  changePoint: {
    timestamp: string | null;
    beforeMean: number | null;
    afterMean: number | null;
  } | null;
  rollingWindow: string;
}

export interface ForecastPoint {
  timestamp: string;
  forecast: number | null;
  lower80: number | null;
  upper80: number | null;
  lower95: number | null;
  upper95: number | null;
}

export interface ForecastRow {
  timestamp: string;
  history: number | null;
  forecast: number | null;
  lower80: number | null;
  upper80: number | null;
  lower95: number | null;
  upper95: number | null;
  band80: number | null;
  band95: number | null;
}

export interface ForecastData {
  rows: ForecastRow[];
  history: Array<{ timestamp: string; actual: number | null }>;
  forecast: ForecastPoint[];
  targetLabel: string;
  bestModel: string | null;
  frequency: string | null;
  horizon: number | null;
  backtestMetrics: Record<string, number | null>;
  models: Array<{ modelName: string; backtestMetrics: Record<string, number | null> }>;
  limitations: string | null;
}

export interface ScatterPoint {
  x: number;
  y: number;
  cluster?: number;
  clusterLabel?: string;
  colorRole?: ColorRole;
}

export interface ScatterData {
  points: ScatterPoint[];
  xLabel: string;
  yLabel: string;
  xUnit?: string | null;
  yUnit?: string | null;
  identityLine: boolean;
  groups: Array<{ id: string; label: string; colorRole: ColorRole }>;
  sampling: SamplingMetadata;
  excludedNonFinite: number;
}

export interface RocPoint {
  fpr: number;
  tpr: number;
}

export interface RocData {
  points: RocPoint[];
  baseline: RocPoint[];
  auc: number | null;
  optimalThreshold: number | null;
  optimalF1: number | null;
  defaultThreshold: number | null;
  method: string;
  note: string;
}

export interface SensitivityLever {
  lever: string;
  low: number;
  high: number;
  swing: number;
}

export interface SensitivityData {
  levers: SensitivityLever[];
  baselineOutcome: number | null;
  proposedOutcome: number | null;
  metricName: string;
  scenarioType: string | null;
  disclaimer: string | null;
  swingDefinition: string;
}

export interface AllocationRow {
  segment: string;
  recommendedBudget: number | null;
  baselineEqualBudget: number | null;
  budgetSharePct: number | null;
  observedMean: number | null;
  observations: number | null;
}

export interface AllocationData {
  allocations: AllocationRow[];
  totalBudget: number | null;
  estimatedLiftPct: number | null;
  groupColumn: string;
  valueColumn: string;
  method: string | null;
  disclaimer: string | null;
}

export interface ChartTableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export interface ChartTable {
  columns: ChartTableColumn[];
  rows: Array<Record<string, JsonScalar>>;
}

export interface ChartExportBundle {
  filename: string;
  csvRows: Array<Record<string, JsonScalar>>;
  json: Record<string, unknown>;
}
