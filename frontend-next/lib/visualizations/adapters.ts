/**
 * Typed adapters from existing FastAPI response payloads to chart data.
 *
 * Adapters never recompute statistical metrics. They validate, relabel, and
 * reshape engine output, preserve null vs zero, and disclose sampling.
 */
import type {
  AllocationData,
  BarChartData,
  BarDatum,
  BoxPlotData,
  CorrelationCell,
  CorrelationMatrixData,
  ForecastData,
  ForecastPoint,
  ForecastRow,
  HistogramBin,
  HistogramData,
  NetworkEdge,
  NetworkNode,
  RelationshipNetworkData,
  RocData,
  SamplingMetadata,
  ScatterData,
  ScatterPoint,
  SensitivityData,
  TemporalSeriesData,
  TimeSeriesPoint,
} from '@/types/visualization';
import { CLUSTER_ROLES, qualityRole, severityRole } from './theme';
import {
  asArray,
  asRecord,
  assertCondition,
  finiteOrNull,
  integerOrNull,
  stringOrNull,
  validateAllocationData,
  validateBarChartData,
  validateCorrelationMatrix,
  validateForecastData,
  validateHistogramData,
  validateRocData,
  validateScatterData,
  validateSensitivityData,
  validateTimeSeriesData,
  VisualizationDataError,
} from './validation';

function elementAt(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
}

function parseBinBounds(label: string): { lower: number | null; upper: number | null } {
  const match = label.match(/^\s*(-?\d+(?:\.\d+)?)\s*[–-]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return { lower: null, upper: null };
  return { lower: Number(match[1]), upper: Number(match[2]) };
}

export function adaptHistogram(inspection: unknown, columnName?: string): HistogramData {
  const obj = asRecord(inspection, 'Column inspection');
  const metadata = obj.distribution_metadata && typeof obj.distribution_metadata === 'object' ? (obj.distribution_metadata as Record<string, unknown>) : null;
  const rawBins = Array.isArray(obj.distribution_bins)
    ? obj.distribution_bins
    : asArray(obj.distribution, 'Column distribution');
  const kind: HistogramData['kind'] = metadata?.kind === 'categorical' ? 'categorical' : 'histogram';
  const bins: HistogramBin[] = rawBins.map((raw, index) => {
    const bin = asRecord(raw, `Distribution bin ${index}`);
    const label = String(bin.label ?? bin.bin ?? `Bin ${index + 1}`);
    const count = finiteOrNull(bin.count);
    if (count === null || count < 0) throw new VisualizationDataError(`Distribution bin "${label}" has an invalid count.`);
    const parsedBounds = kind === 'histogram' ? parseBinBounds(label) : { lower: null, upper: null };
    return {
      index: integerOrNull(bin.index) ?? index,
      label,
      lower: finiteOrNull(bin.lower) ?? parsedBounds.lower,
      upper: finiteOrNull(bin.upper) ?? parsedBounds.upper,
      count,
      percentage: finiteOrNull(bin.percentage),
    };
  });
  const observations = integerOrNull(metadata?.observations) ?? bins.reduce((sum, bin) => sum + bin.count, 0);
  if (bins.length === 0 && observations > 0) {
    throw new VisualizationDataError('Distribution data is missing bins.');
  }
  const binEdgesFromMeta = Array.isArray(metadata?.bin_edges)
    ? (metadata.bin_edges as unknown[]).map(finiteOrNull).filter((v): v is number => v !== null)
    : [];
  const binEdges =
    kind === 'histogram' && binEdgesFromMeta.length === bins.length + 1
      ? binEdgesFromMeta
      : kind === 'histogram' && bins.every((b) => b.lower !== null && b.upper !== null) && bins.length > 0
        ? [bins[0].lower as number, ...bins.map((b) => b.upper as number)]
        : [];
  const data: HistogramData = {
    columnName: stringOrNull(obj.column_name) ?? columnName ?? 'Column',
    kind,
    bins,
    binEdges,
    observations,
    totalRows: integerOrNull(obj.row_count) ?? observations,
    missingRows: integerOrNull(obj.missing_count) ?? 0,
    missingPct: finiteOrNull(obj.missing_pct) ?? 0,
    sampled: metadata?.sampled === true,
    method: stringOrNull(metadata?.method) ?? (kind === 'histogram' ? 'numpy.histogram_equal_width' : 'frequency_count'),
    truncatedCategories: metadata?.truncated === true,
    categoriesTotal: integerOrNull(metadata?.categories_total),
    categoriesShown: integerOrNull(metadata?.categories_shown) ?? (kind === 'categorical' ? bins.length : null),
    otherCount: integerOrNull(metadata?.other_count) ?? 0,
    note: stringOrNull(metadata?.note),
  };
  return bins.length > 0 ? validateHistogramData(data) : data;
}

export function adaptBoxPlot(inspection: unknown, outlierProfile?: unknown, columnName?: string): BoxPlotData | null {
  const obj = asRecord(inspection, 'Column inspection');
  const q = obj.quantiles && typeof obj.quantiles === 'object' ? (obj.quantiles as Record<string, unknown>) : {};
  const p25 = finiteOrNull(q.p25);
  const median = finiteOrNull(q.median);
  const p75 = finiteOrNull(q.p75);
  if (p25 === null || median === null || p75 === null) return null;

  const outlier = outlierProfile && typeof outlierProfile === 'object' ? (outlierProfile as Record<string, unknown>) : null;
  const methods = outlier?.methods && typeof outlier.methods === 'object' ? (outlier.methods as Record<string, unknown>) : {};
  const outlierCounts: BoxPlotData['outlierCounts'] = [];
  const labels: Record<string, string> = { iqr: 'IQR (Tukey)', zscore: 'Z-score', modified_zscore: 'Modified Z-score (MAD)' };
  for (const key of ['iqr', 'zscore', 'modified_zscore']) {
    const detail = methods[key];
    if (detail && typeof detail === 'object') {
      const d = detail as Record<string, unknown>;
      const count = finiteOrNull(d.outlier_count);
      if (d.status === 'evaluated' && count !== null) {
        outlierCounts.push({
          method: labels[key] || key,
          count,
          percentage: finiteOrNull(d.outlier_percentage),
          threshold: finiteOrNull(d.threshold) ?? finiteOrNull(d.upper_bound),
        });
      }
    }
  }
  return {
    columnName: stringOrNull(obj.column_name) ?? columnName ?? 'Column',
    min: finiteOrNull(q.min),
    p25,
    median,
    p75,
    max: finiteOrNull(q.max),
    p95: finiteOrNull(q.p95),
    p99: finiteOrNull(q.p99),
    mean: finiteOrNull(q.mean),
    std: finiteOrNull(q.std),
    sampleSize: integerOrNull(obj.row_count),
    finiteCount: integerOrNull(outlier?.finite_count),
    outlierCounts,
    whiskerDefinition: 'Whiskers span the observed minimum and maximum. Quartiles and outliers come from the backend; no extra trimming is applied in the browser.',
  };
}

export function adaptQualityBars(quality: unknown): BarChartData {
  const obj = asRecord(quality, 'Quality report');
  const dims = asArray(obj.dimensions ?? [], 'Quality dimensions');
  const bars: BarDatum[] = dims.map((raw, index) => {
    const dim = asRecord(raw, `Quality dimension ${index}`);
    const name = String(dim.dimension ?? `dimension_${index}`);
    const score = finiteOrNull(dim.score);
    const inferred = dim.measurement_type === 'inferred_proxy';
    return {
      key: name,
      label: name.replace(/_/g, ' '),
      value: score,
      colorRole: qualityRole(score, inferred, stringOrNull(dim.status)),
      displayValue: score === null ? 'Not applicable' : `${score}%`,
      note: stringOrNull(dim.evidence) ?? undefined,
    };
  });
  return validateBarChartData({
    bars,
    valueLabel: 'Quality score',
    unit: 'percent',
    referenceValue: 90,
    referenceLabel: '90% target threshold',
    method: '7-dimension quality scorer',
  });
}

export function adaptSegmentDrivers(diagnostic: unknown): BarChartData {
  const obj = asRecord(diagnostic, 'Diagnostic report');
  const rows = asArray(obj.segment_drivers ?? [], 'Segment drivers');
  const bars: BarDatum[] = rows.map((raw, index) => {
    const row = asRecord(raw, `Segment driver ${index}`);
    const segment = String(row.segment ?? `segment_${index}`);
    const delta = finiteOrNull(row.delta_vs_global_mean);
    return {
      key: `${segment}-${index}`,
      label: segment,
      value: delta,
      secondaryValue: finiteOrNull(row.mean),
      colorRole: delta !== null && delta < 0 ? 'tertiary' : 'primary',
      note: `count=${integerOrNull(row.count) ?? 'n/a'}, share=${finiteOrNull(row.share_of_total_pct) ?? 'n/a'}%, sum=${finiteOrNull(row.sum) ?? 'n/a'}`,
    };
  });
  return validateBarChartData({
    bars,
    valueLabel: 'Difference from global mean',
    referenceValue: 0,
    referenceLabel: 'Global mean',
    method: 'segment_decomposition',
  });
}

export function adaptNumericDrivers(diagnostic: unknown, limit = 8): BarChartData {
  const obj = asRecord(diagnostic, 'Diagnostic report');
  const rows = asArray(obj.numeric_drivers ?? [], 'Numeric drivers').slice(0, limit);
  const bars: BarDatum[] = rows.map((raw, index) => {
    const row = asRecord(raw, `Numeric driver ${index}`);
    const feature = String(row.feature ?? `feature_${index}`);
    const r = finiteOrNull(row.pearson_r);
    return {
      key: feature,
      label: feature,
      value: r,
      colorRole: r !== null && r < 0 ? 'secondary' : 'primary',
      note: `Absolute correlation |r| = ${finiteOrNull(row.abs_r) ?? 'n/a'}`,
    };
  });
  return validateBarChartData({
    bars,
    valueLabel: 'Pearson correlation with metric',
    referenceValue: 0,
    referenceLabel: 'No linear association (r = 0)',
    method: 'pearson_correlation',
  });
}

export function adaptFeatureImportance(items: unknown, options: { valueKey?: string; stdKey?: string; limit?: number; valueLabel?: string; colorRole?: BarDatum['colorRole'] } = {}): BarChartData {
  const { valueKey = 'importance', stdKey, limit = 10, valueLabel = 'Feature importance', colorRole = 'primary' } = options;
  const rows = asArray(items, 'Feature importance');
  const bars: BarDatum[] = rows
    .map((raw, index) => {
      const row = asRecord(raw, `Feature importance row ${index}`);
      const feature = String(row.feature ?? `feature_${index}`);
      return {
        key: feature,
        label: feature,
        value: finiteOrNull(row[valueKey]),
        error: stdKey ? finiteOrNull(row[stdKey]) : null,
        colorRole,
      };
    })
    .filter((bar) => bar.value !== null)
    .sort((a, b) => (b.value as number) - (a.value as number))
    .slice(0, limit);
  return validateBarChartData({ bars, valueLabel, referenceValue: 0, referenceLabel: 'Zero importance' });
}

export function adaptPermutationImportance(explainability: unknown, limit = 10): BarChartData {
  const obj = asRecord(explainability, 'Explainability result');
  return adaptFeatureImportance(obj.permutation_importance, {
    valueKey: 'importance_mean',
    stdKey: 'importance_std',
    limit,
    valueLabel: 'Permutation importance (mean metric drop)',
    colorRole: 'secondary',
  });
}

export function adaptLocalContributions(explainability: unknown, limit = 7): BarChartData {
  const obj = asRecord(explainability, 'Explainability result');
  const local = asRecord(obj.local_explanation, 'Local explanation');
  const rows = asArray(local.top_contributions ?? [], 'Local contributions').slice(0, limit);
  const bars: BarDatum[] = rows.map((raw, index) => {
    const row = asRecord(raw, `Local contribution ${index}`);
    const feature = String(row.feature ?? `feature_${index}`);
    const value = finiteOrNull(row.contribution);
    return {
      key: feature,
      label: `${feature} = ${row.observed_value === null || row.observed_value === undefined ? 'Null' : String(row.observed_value)}`,
      value,
      colorRole: value !== null && value < 0 ? 'error' : 'primary',
    };
  });
  return validateBarChartData({
    bars,
    valueLabel: 'Contribution to prediction',
    referenceValue: 0,
    referenceLabel: 'No contribution',
    method: 'local_explanation',
  });
}

export function adaptCorrelationMatrix(report: unknown, selectedColumns?: string[], maxColumns = 10): CorrelationMatrixData {
  const obj = asRecord(report, 'Relationship report');
  const base = asRecord(obj.base_relationships ?? {}, 'Base relationships');
  const allNumeric = asArray(base.numeric_columns ?? [], 'Numeric columns').map(String);
  const columns = (selectedColumns && selectedColumns.length > 0 ? selectedColumns : allNumeric.slice(0, maxColumns)).filter((column) => allNumeric.includes(column));
  const settings = base.settings && typeof base.settings === 'object' ? (base.settings as Record<string, unknown>) : {};
  const pearsonRows = asArray(base.numeric_relationships ?? [], 'Numeric relationships');
  const pairLookup = new Map<string, Record<string, unknown>>();
  for (const raw of pearsonRows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    if (row.method !== 'pearson') continue;
    pairLookup.set(`${row.column_a}|${row.column_b}`, row);
    pairLookup.set(`${row.column_b}|${row.column_a}`, row);
  }
  const cells: CorrelationCell[] = [];
  for (const row of columns) {
    for (const column of columns) {
      if (row === column) {
        cells.push({
          row,
          column,
          coefficient: 1,
          pValue: null,
          adjustedPValue: null,
          statisticallySignificant: null,
          observations: null,
          strength: 'identity',
          method: 'pearson',
          reason: 'Identity diagonal: a variable has correlation 1 with itself by definition.',
        });
        continue;
      }
      const match = pairLookup.get(`${row}|${column}`);
      if (!match) {
        cells.push({
          row,
          column,
          coefficient: null,
          pValue: null,
          adjustedPValue: null,
          statisticallySignificant: null,
          observations: null,
          strength: null,
          method: 'pearson',
          reason: 'Not available: the backend did not return a Pearson result for this pair.',
        });
        continue;
      }
      const coefficient = finiteOrNull(match.coefficient);
      cells.push({
        row,
        column,
        coefficient,
        pValue: finiteOrNull(match.p_value),
        adjustedPValue: finiteOrNull(match.adjusted_p_value),
        statisticallySignificant: typeof match.statistically_significant === 'boolean' ? match.statistically_significant : null,
        observations: integerOrNull(match.observations),
        strength: stringOrNull(match.strength),
        method: String(match.method ?? 'pearson'),
        reason: coefficient === null ? 'Not available: coefficient is not finite.' : undefined,
      });
    }
  }
  return validateCorrelationMatrix({
    columns,
    allNumericColumns: allNumeric,
    cells,
    methodLabel: 'Pearson correlation (r) with Benjamini-Hochberg FDR-adjusted p-values',
    significanceLevel: finiteOrNull(settings.significance_level) ?? 0.05,
    multipleTestingMethod: stringOrNull(settings.multiple_testing_method),
    truncated: columns.length < allNumeric.length,
    warning: stringOrNull(base.interpretation_warning),
  });
}

export function adaptRelationshipNetwork(report: unknown, maxEdges = 120): RelationshipNetworkData {
  const obj = asRecord(report, 'Relationship report');
  const net = asRecord(obj.network ?? {}, 'Relationship network');
  const nodes: NetworkNode[] = asArray(net.nodes ?? [], 'Network nodes').map((raw, index) => {
    const node = asRecord(raw, `Network node ${index}`);
    return {
      id: String(node.id ?? `node_${index}`),
      group: node.group === 'categorical' ? 'categorical' : 'numeric',
    };
  });
  const nodeIds = new Set(nodes.map((node) => node.id));
  const rawEdges = asArray(net.edges ?? [], 'Network edges');
  const edges: NetworkEdge[] = rawEdges
    .map((raw, index): NetworkEdge | null => {
      if (!raw || typeof raw !== 'object') return null;
      const edge = raw as Record<string, unknown>;
      const source = String(edge.source ?? '');
      const target = String(edge.target ?? '');
      const weight = finiteOrNull(edge.weight);
      const signedValue = finiteOrNull(edge.signed_value);
      if (!nodeIds.has(source) || !nodeIds.has(target) || weight === null || signedValue === null) return null;
      return {
        source,
        target,
        weight: Math.max(0, Math.min(1, weight)),
        signedValue,
        pValue: finiteOrNull(edge.p_value),
        edgeType: String(edge.edge_type ?? `edge_${index}`),
      };
    })
    .filter((edge): edge is NetworkEdge => edge !== null)
    .slice(0, maxEdges);
  return { nodes, edges, totalEdgesBeforeLimit: rawEdges.length };
}

function minMaxDownsample(points: TimeSeriesPoint[], maxPoints: number): { points: TimeSeriesPoint[]; indices: number[] } {
  if (points.length <= maxPoints) return { points, indices: points.map((_, index) => index) };
  const bucketCount = Math.max(1, Math.floor(maxPoints / 2));
  const bucketSize = points.length / bucketCount;
  const keep = new Set<number>([0, points.length - 1]);
  for (let b = 0; b < bucketCount; b += 1) {
    const start = Math.floor(b * bucketSize);
    const end = Math.min(points.length, Math.floor((b + 1) * bucketSize));
    let minIndex = -1;
    let maxIndex = -1;
    let minValue = Infinity;
    let maxValue = -Infinity;
    for (let i = start; i < end; i += 1) {
      const value = points[i].value;
      if (value === null) continue;
      if (value < minValue) {
        minValue = value;
        minIndex = i;
      }
      if (value > maxValue) {
        maxValue = value;
        maxIndex = i;
      }
    }
    if (minIndex >= 0) keep.add(minIndex);
    if (maxIndex >= 0) keep.add(maxIndex);
  }
  const indices = Array.from(keep).sort((a, b) => a - b);
  return { points: indices.map((index) => points[index]), indices };
}

export function adaptTemporalSeries(temporal: unknown, maxPoints = 360): TemporalSeriesData {
  const obj = asRecord(temporal, 'Temporal report');
  const rawSeries = asArray(obj.series ?? [], 'Temporal series');
  const points: TimeSeriesPoint[] = rawSeries.map((raw, index) => {
    const point = asRecord(raw, `Temporal point ${index}`);
    return {
      timestamp: String(point.timestamp ?? ''),
      value: finiteOrNull(point.value),
      rollingMean: finiteOrNull(point.rolling_mean),
    };
  });
  const totalPeriods = integerOrNull(obj.total_periods);
  const backendTruncated = totalPeriods !== null && points.length < totalPeriods;
  const sampledResult = minMaxDownsample(points, maxPoints);
  const downsampled = sampledResult.points.length < points.length;
  const sampling: SamplingMetadata = {
    sampled: downsampled || backendTruncated,
    method: downsampled ? 'min_max_bucket_downsample' : backendTruncated ? 'latest_periods_from_backend' : undefined,
    sample_size: sampledResult.points.length,
    population_size: totalPeriods ?? points.length,
    note:
      backendTruncated && downsampled
        ? `Backend returns the latest ${points.length} periods; the view downsamples them to ${sampledResult.points.length} points while preserving local minima and maxima. Statistical summaries use the full series.`
        : backendTruncated
          ? `Backend returns the latest ${points.length} of ${totalPeriods} periods. Trend and change-point values still come from all periods.`
          : downsampled
            ? `View downsamples ${points.length} points to ${sampledResult.points.length} with min/max buckets for rendering performance.`
            : undefined,
  };
  const trend = obj.trend && typeof obj.trend === 'object' ? (obj.trend as Record<string, unknown>) : {};
  const cp = obj.change_point && typeof obj.change_point === 'object' ? (obj.change_point as Record<string, unknown>) : null;
  return validateTimeSeriesData({
    points: sampledResult.points,
    metricLabel: String(obj.metric_label ?? 'observed value'),
    dateColumn: String(obj.date_column ?? ''),
    valueColumn: stringOrNull(obj.value_column),
    aggregation: stringOrNull(obj.aggregation),
    frequency: stringOrNull(obj.frequency),
    totalPeriods,
    displayedPeriods: points.length,
    sampled: sampling,
    backendTruncated,
    trend: {
      direction: stringOrNull(trend.direction),
      slopePerPeriod: finiteOrNull(trend.slope_per_period),
      rSquared: finiteOrNull(trend.r_squared),
      pValue: finiteOrNull(trend.p_value),
    },
    changePoint: cp
      ? {
          timestamp: stringOrNull(cp.timestamp),
          beforeMean: finiteOrNull(cp.before_mean),
          afterMean: finiteOrNull(cp.after_mean),
        }
      : null,
    rollingWindow: 'Rolling mean uses the window computed by the backend (7 periods, or fewer for short series).',
  });
}

export function adaptForecast(result: unknown): ForecastData {
  const obj = asRecord(result, 'Forecast result');
  assertCondition(obj.status === 'completed', 'Forecast did not complete.');
  const history = asArray(obj.history ?? [], 'Forecast history').map((raw, index) => {
    const row = asRecord(raw, `Forecast history row ${index}`);
    return { timestamp: String(row.timestamp ?? ''), actual: finiteOrNull(row.actual) };
  });
  const forecast: ForecastPoint[] = asArray(obj.forecast ?? [], 'Forecast points').map((raw, index) => {
    const row = asRecord(raw, `Forecast point ${index}`);
    return {
      timestamp: String(row.timestamp ?? ''),
      forecast: finiteOrNull(row.forecast),
      lower80: finiteOrNull(row.lower_80),
      upper80: finiteOrNull(row.upper_80),
      lower95: finiteOrNull(row.lower_95),
      upper95: finiteOrNull(row.upper_95),
    };
  });
  if (history.length === 0 && forecast.length === 0) throw new VisualizationDataError('Forecast response has no history or forecast points.');
  const rows: ForecastRow[] = [
    ...history.map((row) => ({
      timestamp: row.timestamp,
      history: row.actual,
      forecast: null,
      lower80: null,
      upper80: null,
      lower95: null,
      upper95: null,
      band80: null,
      band95: null,
    })),
    ...forecast.map((row) => ({
      timestamp: row.timestamp,
      history: null,
      forecast: row.forecast,
      lower80: row.lower80,
      upper80: row.upper80,
      lower95: row.lower95,
      upper95: row.upper95,
      band80: row.lower80 !== null && row.upper80 !== null ? row.upper80 - row.lower80 : null,
      band95: row.lower95 !== null && row.upper95 !== null ? row.upper95 - row.lower95 : null,
    })),
  ];
  const rawModels = Array.isArray(obj.models) ? obj.models : [];
  const models = rawModels.map((raw, index) => {
    const model = asRecord(raw, `Forecast model ${index}`);
    const metrics: Record<string, number | null> = {};
    const rawMetrics = model.backtest_metrics && typeof model.backtest_metrics === 'object' ? (model.backtest_metrics as Record<string, unknown>) : {};
    for (const [key, value] of Object.entries(rawMetrics)) metrics[key] = finiteOrNull(value);
    return { modelName: String(model.model_name ?? `model_${index}`), backtestMetrics: metrics };
  });
  return validateForecastData({
    rows,
    history,
    forecast,
    targetLabel: String(obj.target_label ?? 'Forecast target'),
    bestModel: stringOrNull(obj.best_model),
    frequency: stringOrNull(obj.frequency),
    horizon: integerOrNull(obj.horizon),
    backtestMetrics: models[0]?.backtestMetrics ?? {},
    models,
    limitations: stringOrNull(obj.limitations),
  });
}

export function adaptRocCurve(diagnostics: unknown, modelCard?: unknown): RocData {
  const obj = asRecord(diagnostics, 'Model diagnostics');
  const raw = asArray(obj.roc_curve ?? [], 'ROC curve');
  const points = raw
    .map((value, index) => {
      const row = asRecord(value, `ROC point ${index}`);
      const fpr = finiteOrNull(row.fpr);
      const tpr = finiteOrNull(row.tpr);
      if (fpr === null || tpr === null) throw new VisualizationDataError(`ROC point ${index} is malformed.`);
      return { fpr, tpr };
    })
    .sort((a, b) => a.fpr - b.fpr);
  if (points.length === 0) throw new VisualizationDataError('ROC curve has no points.');
  const card = modelCard && typeof modelCard === 'object' ? (modelCard as Record<string, unknown>) : {};
  const performance = card.performance && typeof card.performance === 'object' ? (card.performance as Record<string, unknown>) : {};
  const threshold = obj.threshold_optimization && typeof obj.threshold_optimization === 'object' ? (obj.threshold_optimization as Record<string, unknown>) : {};
  return validateRocData({
    points,
    baseline: [
      { fpr: 0, tpr: 0 },
      { fpr: 1, tpr: 1 },
    ],
    auc: finiteOrNull(performance.roc_auc),
    optimalThreshold: finiteOrNull(threshold.optimal_f1_threshold),
    optimalF1: finiteOrNull(threshold.optimal_f1_score),
    defaultThreshold: finiteOrNull(threshold.default_threshold),
    method: 'Held-out test ROC curve. Random baseline is the diagonal.',
    note: 'The area under the curve comes from the backend model card. The browser does not recalculate AUC.',
  });
}

export function adaptResidualScatter(diagnostics: unknown, populationSize?: number | null): ScatterData {
  const obj = asRecord(diagnostics, 'Model diagnostics');
  const raw = asArray(obj.residual_sample ?? [], 'Residual sample');
  let excludedNonFinite = 0;
  const points: ScatterPoint[] = [];
  for (const value of raw) {
    if (!value || typeof value !== 'object') {
      excludedNonFinite += 1;
      continue;
    }
    const row = value as Record<string, unknown>;
    const x = finiteOrNull(row.actual);
    const y = finiteOrNull(row.predicted);
    if (x === null || y === null) {
      excludedNonFinite += 1;
      continue;
    }
    points.push({ x, y });
  }
  const population = populationSize ?? null;
  return validateScatterData({
    points,
    xLabel: 'Actual',
    yLabel: 'Predicted',
    identityLine: true,
    groups: [{ id: 'heldout', label: 'Held-out test rows', colorRole: 'secondary' }],
    sampling: {
      sampled: true,
      method: 'backend_residual_sample_first_100',
      sample_size: points.length,
      population_size: population,
      note: 'The backend returns at most the first 100 held-out test rows for this scatter plot. Model metrics use the full test set.',
    },
    excludedNonFinite,
  });
}

export function adaptPcaScatter(unsupervised: unknown): ScatterData {
  const obj = asRecord(unsupervised, 'Unsupervised result');
  const pca = asRecord(obj.pca ?? {}, 'PCA result');
  const raw = asArray(pca.projection_sample ?? [], 'PCA projection sample');
  const clusterProfiles = asArray(elementAt(elementAt(obj, 'kmeans'), 'cluster_profiles') ?? [], 'Cluster profiles');
  const clusterIds = clusterProfiles
    .map((profile) => integerOrNull(elementAt(profile, 'cluster_id')))
    .filter((id): id is number => id !== null)
    .sort((a, b) => a - b);
  const groups = clusterIds.map((id, index) => ({
    id: String(id),
    label: `Cluster ${id}`,
    colorRole: CLUSTER_ROLES[index % CLUSTER_ROLES.length],
  }));
  let excludedNonFinite = 0;
  const points: ScatterPoint[] = [];
  for (const value of raw) {
    if (!value || typeof value !== 'object') {
      excludedNonFinite += 1;
      continue;
    }
    const row = value as Record<string, unknown>;
    const x = finiteOrNull(row.pc1);
    const y = finiteOrNull(row.pc2);
    const cluster = integerOrNull(row.cluster);
    if (x === null || y === null || cluster === null) {
      excludedNonFinite += 1;
      continue;
    }
    const group = groups.find((entry) => entry.id === String(cluster));
    points.push({ x, y, cluster, clusterLabel: group?.label ?? `Cluster ${cluster}`, colorRole: group?.colorRole ?? 'muted' });
  }
  const rowsClustered = integerOrNull(obj.rows_clustered);
  return validateScatterData({
    points,
    xLabel: 'PC1',
    yLabel: 'PC2',
    identityLine: false,
    groups,
    sampling: {
      sampled: true,
      method: 'backend_pca_projection_first_300',
      sample_size: points.length,
      population_size: rowsClustered,
      note: 'The backend returns at most the first 300 clustered rows for this projection. Cluster profiles use all clustered rows.',
    },
    excludedNonFinite,
  });
}

export function adaptSensitivity(simulation: unknown): SensitivityData {
  const obj = asRecord(simulation, 'Decision simulation');
  assertCondition(obj.status === 'completed', 'Decision simulation did not complete.');
  const raw = asArray(obj.sensitivity_tornado ?? [], 'Sensitivity tornado');
  const levers = raw
    .map((value, index) => {
      const row = asRecord(value, `Sensitivity lever ${index}`);
      const low = finiteOrNull(row.low_minus_10pp);
      const high = finiteOrNull(row.high_plus_10pp);
      const swing = finiteOrNull(row.swing);
      if (low === null || high === null || swing === null) throw new VisualizationDataError(`Sensitivity lever ${index} is malformed.`);
      return { lever: String(row.lever ?? `Lever ${index + 1}`), low, high, swing };
    })
    .sort((a, b) => b.swing - a.swing);
  return validateSensitivityData({
    levers,
    baselineOutcome: finiteOrNull(obj.baseline_outcome),
    proposedOutcome: finiteOrNull(obj.proposed_outcome),
    metricName: String(obj.metric_name ?? 'Decision outcome'),
    scenarioType: stringOrNull(obj.scenario_type),
    disclaimer: stringOrNull(obj.disclaimer),
    swingDefinition: 'Each bar spans the outcome when one lever moves −10 and +10 percentage points around the proposed scenario; swing is |high − low|.',
  });
}

export function adaptAllocation(optimization: unknown): AllocationData {
  const obj = asRecord(optimization, 'Decision optimization');
  assertCondition(obj.status === 'completed', 'Decision optimization did not complete.');
  const raw = asArray(obj.allocations ?? [], 'Allocations');
  const allocations = raw.map((value, index) => {
    const row = asRecord(value, `Allocation ${index}`);
    return {
      segment: String(row.segment ?? `Segment ${index + 1}`),
      recommendedBudget: finiteOrNull(row.recommended_budget),
      baselineEqualBudget: finiteOrNull(row.baseline_equal_budget),
      budgetSharePct: finiteOrNull(row.budget_share_pct),
      observedMean: finiteOrNull(row.observed_mean),
      observations: integerOrNull(row.observations),
    };
  });
  return validateAllocationData({
    allocations,
    totalBudget: finiteOrNull(obj.total_budget),
    estimatedLiftPct: finiteOrNull(obj.estimated_lift_pct),
    groupColumn: String(obj.group_column ?? 'segment'),
    valueColumn: String(obj.value_column ?? 'value'),
    method: stringOrNull(obj.method),
    disclaimer: stringOrNull(obj.disclaimer),
  });
}

export function adaptDecisionTrustPerturbations(trust: unknown): BarChartData {
  const obj = asRecord(trust, 'Trust report');
  const raw = asArray(obj.perturbation_tests ?? [], 'Perturbation tests');
  const bars: BarDatum[] = raw.map((value, index) => {
    const row = asRecord(value, `Perturbation test ${index}`);
    const shift = finiteOrNull(row.metric_shift_pct);
    return {
      key: `perturbation_${index}`,
      label: String(row.perturbation ?? `Perturbation ${index + 1}`),
      value: shift,
      colorRole: row.stable === true ? 'secondary' : 'warning',
      note: row.stable === true ? 'Stable (< 5% mean shift)' : 'Sensitive (>= 5% mean shift)',
      displayValue: shift === null ? 'Not available' : `${shift}%`,
    };
  });
  return validateBarChartData({
    bars,
    valueLabel: 'Mean metric shift after perturbation',
    unit: 'percent',
    referenceValue: 5,
    referenceLabel: 'Stability threshold (5%)',
    method: 'perturbation_stability_test',
  });
}

export function adaptMissingBars(profiling: unknown): BarChartData {
  const obj = asRecord(profiling, 'Profiling report');
  const missing = asRecord(elementAt(elementAt(obj, 'modules'), 'missing_values') ?? {}, 'Missing-value module');
  const result = asRecord(missing.result ?? {}, 'Missing-value result');
  const raw = asArray(result.columns ?? [], 'Missing-value columns');
  const bars: BarDatum[] = raw.map((value, index) => {
    const row = asRecord(value, `Missing-value column ${index}`);
    const pct = finiteOrNull(row.missing_percentage);
    return {
      key: String(row.column_name ?? `column_${index}`),
      label: String(row.column_name ?? `column_${index}`),
      value: pct,
      colorRole: severityRole(stringOrNull(row.severity)),
      displayValue: pct === null ? 'Not available' : `${pct}%`,
      note: `${integerOrNull(row.missing_count) ?? 0} missing of ${integerOrNull(row.valid_count) ?? 0} non-null · ${stringOrNull(row.recommended_action) ?? ''}`,
    };
  });
  return validateBarChartData({
    bars,
    valueLabel: 'Missing percentage of rows',
    unit: 'percent',
    referenceValue: null,
    referenceLabel: null,
    method: 'missing_value_profile',
  });
}

export function adaptValidationBars(validation: unknown): BarChartData {
  const obj = asRecord(validation, 'Validation report');
  const business = obj.business_rules && typeof obj.business_rules === 'object' ? (obj.business_rules as Record<string, unknown>) : {};
  const issues = Array.isArray(business.issues) ? business.issues : [];
  const bars: BarDatum[] = issues.map((raw, index) => {
    const issue = asRecord(raw, `Validation issue ${index}`);
    return {
      key: String(issue.rule_id ?? `rule_${index}`),
      label: `${issue.rule_id ?? 'rule'} · ${issue.name ?? ''}`,
      value: finiteOrNull(issue.affected_rows),
      colorRole: severityRole(stringOrNull(issue.severity)),
      note: `${stringOrNull(issue.business_impact) ?? ''} (${integerOrNull(issue.excepted_rows) ?? 0} excepted)`,
    };
  });
  if (bars.length === 0) {
    for (const [label, key, colorRole] of [
      ['Schema violations', 'schema', 'primary'],
      ['Constraint violations', 'constraints', 'primary'],
      ['Business-rule flags', 'business_rules', 'warning'],
    ] as const) {
      const layer = obj[key] && typeof obj[key] === 'object' ? (obj[key] as Record<string, unknown>) : {};
      const summary = layer.summary && typeof layer.summary === 'object' ? (layer.summary as Record<string, unknown>) : {};
      bars.push({
        key,
        label,
        value: finiteOrNull(summary.affected_rows) ?? 0,
        colorRole,
        note: `Status: ${stringOrNull(layer.status) ?? 'not available'}`,
      });
    }
  }
  return validateBarChartData({
    bars,
    valueLabel: 'Affected rows',
    unit: 'rows',
    referenceValue: 0,
    referenceLabel: 'Zero flagged rows',
    method: 'contextual_business_rules',
  });
}

export function buildSamplingNote(sampling?: SamplingMetadata | null): string | undefined {
  if (!sampling?.sampled) return undefined;
  const parts: string[] = [];
  if (sampling.sample_size != null && sampling.population_size != null) parts.push(`Showing ${sampling.sample_size} of ${sampling.population_size} records.`);
  else if (sampling.sample_size != null) parts.push(`Showing a sample of ${sampling.sample_size} records.`);
  if (sampling.method) parts.push(`Method: ${sampling.method.replace(/_/g, ' ')}.`);
  if (sampling.note) parts.push(sampling.note);
  return parts.join(' ');
}
